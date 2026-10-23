// The alerts job (task 7.1, Г1, ADR-0090): every 5 minutes it checks the thresholds of every
// project and checks in to the worker's cron monitor in Sentry. A crossed threshold is sent once
// per window while it lasts; one that cleared is forgotten, so its next crossing is sent at once.
// The check-in is `ok` when the loops of the process are alive, `error` when one is stuck; a
// stopped worker sends nothing and Sentry reports the missed check-in.
import type { AppDatabase } from "@sfa/db";
import type { Logger } from "pino";
import type { AlertReporter } from "../errors.ts";
import { errorCode } from "../marts/outbox.ts";
import { projectContexts } from "../marts/rebuild.ts";
import { type Breach, projectBreaches } from "./thresholds.ts";

/** Г1: the job runs every 5 minutes. */
export const ALERTS_INTERVAL_MS = 5 * 60_000;
/** ADR-0090 п. 3: a threshold that stays crossed is sent again after 6 hours. */
export const REPEAT_AFTER_MS = 6 * 60 * 60_000;

/** A loop of the process and when it last showed life (ms since epoch). */
export interface Loop {
  name: string;
  lastBeat(): number;
  /** Silent for longer — stuck. */
  staleAfterMs: number;
}

export interface AlertsDeps {
  db: AppDatabase;
  logger: Logger;
  /** Unset: no Sentry, the job only logs. */
  errors?: AlertReporter | undefined;
  loops: Loop[];
  now?: () => Date;
}

export interface AlertsRun {
  /** Crossed now, sent or not. */
  breaches: Breach[];
  /** Sent in this run (new, or crossed for longer than the window). */
  sent: Breach[];
  /** Loops silent for too long. */
  stale: string[];
  /** Projects whose thresholds could not be read. */
  failed: number;
}

export interface Alerts {
  /** One run: thresholds, warnings, check-in. Exposed for tests. */
  run(): Promise<AlertsRun>;
}

const key = (b: Breach) => `${b.threshold}:${b.project.projectId}`;

export function createAlerts(deps: AlertsDeps): Alerts {
  const now = deps.now ?? (() => new Date());
  /** Crossed thresholds and when each was last sent: what the window is counted from. */
  const sentAt = new Map<string, number>();
  return {
    async run() {
      const at = now();
      const result: AlertsRun = { breaches: [], sent: [], stale: [], failed: 0 };
      try {
        for (const project of await projectContexts(deps.db)) {
          try {
            result.breaches.push(...(await projectBreaches(deps.db, project, at)));
          } catch (err) {
            result.failed += 1;
            deps.logger.error(
              { project_id: project.projectId, code: errorCode(err) },
              "alerts: thresholds failed",
            );
          }
        }
      } catch (err) {
        result.failed += 1;
        deps.logger.error({ code: errorCode(err) }, "alerts: projects not listed");
      }
      const crossed = new Set(result.breaches.map(key));
      for (const k of [...sentAt.keys()]) {
        // Cleared (or unreadable this time — then it is sent again on the next crossing).
        if (!crossed.has(k)) sentAt.delete(k);
      }
      for (const breach of result.breaches) {
        const last = sentAt.get(key(breach));
        if (last !== undefined && at.getTime() - last < REPEAT_AFTER_MS) continue;
        sentAt.set(key(breach), at.getTime());
        result.sent.push(breach);
        deps.logger.warn(
          {
            threshold: breach.threshold,
            project_id: breach.project.projectId,
            value: breach.value,
            limit: breach.limit,
          },
          "alerts: threshold crossed",
        );
        deps.errors?.captureThreshold({
          threshold: breach.threshold,
          tenant: breach.project.tenantId,
          project: breach.project.projectId,
          value: breach.value,
          limit: breach.limit,
        });
      }
      for (const loop of deps.loops) {
        if (at.getTime() - loop.lastBeat() > loop.staleAfterMs) result.stale.push(loop.name);
      }
      // The database unreadable is a failure of the worker too: nothing it does works.
      const healthy = result.stale.length === 0 && result.failed === 0;
      if (!healthy) {
        deps.logger.error(
          { stale: result.stale, failed: result.failed },
          "alerts: worker unhealthy",
        );
      }
      deps.errors?.checkIn(healthy ? "ok" : "error");
      return result;
    },
  };
}

export interface AlertsSchedule {
  /** Stops the timer and waits for a running pass. */
  stop(): Promise<void>;
}

/** Runs the job now and then every `intervalMs`; a run never overlaps the previous one. */
export function startAlerts(deps: AlertsDeps, intervalMs = ALERTS_INTERVAL_MS): AlertsSchedule {
  const alerts = createAlerts(deps);
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<unknown> | undefined;
  let stopped = false;
  const tick = async () => {
    try {
      running = alerts.run();
      await running;
    } catch (err) {
      deps.logger.warn({ code: errorCode(err) }, "alerts: run failed");
    } finally {
      running = undefined;
      if (!stopped) timer = setTimeout(() => void tick(), intervalMs);
    }
  };
  void tick();
  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await running?.catch(() => undefined);
    },
  };
}
