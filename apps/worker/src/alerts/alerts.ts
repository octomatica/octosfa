// The alerts job (task 7.1, Г1, ADR-0092): every 5 minutes it checks the thresholds of every
// project and checks in to the worker's cron monitor in Sentry. A crossed threshold is sent once
// per window while it lasts; one that cleared is forgotten, so its next crossing is sent at once.
// The window is kept in `alert_sent` (ADR-0122): a restart of the worker does not reset it.
// The check-in is `ok` when the loops of the process are alive, `error` when one is stuck; a
// stopped worker sends nothing and Sentry reports the missed check-in.
import { type AppDatabase, sql } from "@sfa/db";
import type { Logger } from "pino";
import type { AlertReporter } from "../errors.ts";
import { errorCode, type ProjectContext } from "../marts/outbox.ts";
import { projectContexts } from "../marts/rebuild.ts";
import { type Breach, projectBreaches, type ThresholdName } from "./thresholds.ts";

/** Г1: the job runs every 5 minutes. */
export const ALERTS_INTERVAL_MS = 5 * 60_000;
/** ADR-0092 п. 3: a threshold that stays crossed is sent again after 6 hours. */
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

/**
 * Of the thresholds of `project` crossed at `at`, those to send now: crossed for the first time or
 * last sent a window ago; their time becomes `at`. Rows of thresholds no longer crossed are deleted.
 * One statement decides and records, so two workers do not both send a threshold.
 */
async function due(
  db: AppDatabase,
  project: ProjectContext,
  crossed: ThresholdName[],
  at: Date,
): Promise<Set<string>> {
  // Names are `[a-z_]` (ThresholdName): safe inside an array literal.
  const names = sql`${`{${crossed.join(",")}}`}::text[]`;
  const time = sql`${at.toISOString()}::timestamptz`;
  return db.withContext(project, async (tx) => {
    await tx.execute(sql`
      DELETE FROM alert_sent
       WHERE project_id = ${project.projectId} AND NOT (threshold = ANY(${names}))`);
    if (crossed.length === 0) return new Set<string>();
    const rows = await tx.execute<{ threshold: string }>(sql`
      INSERT INTO alert_sent (tenant_id, project_id, threshold, sent_at)
      SELECT ${project.tenantId}, ${project.projectId}, name, ${time} FROM unnest(${names}) AS name
      ON CONFLICT (project_id, threshold) DO UPDATE SET sent_at = excluded.sent_at
       WHERE alert_sent.sent_at <= excluded.sent_at - make_interval(secs => ${REPEAT_AFTER_MS / 1000})
      RETURNING threshold`);
    return new Set(rows.rows.map((r) => r.threshold));
  });
}

export function createAlerts(deps: AlertsDeps): Alerts {
  const now = deps.now ?? (() => new Date());
  return {
    async run() {
      const at = now();
      const result: AlertsRun = { breaches: [], sent: [], stale: [], failed: 0 };
      try {
        for (const project of await projectContexts(deps.db)) {
          try {
            const breaches = await projectBreaches(deps.db, project, at);
            result.breaches.push(...breaches);
            // An unreadable project keeps its rows: the window goes on when it is readable again.
            const send = await due(
              deps.db,
              project,
              breaches.map((b) => b.threshold),
              at,
            );
            result.sent.push(...breaches.filter((b) => send.has(b.threshold)));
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
      for (const breach of result.sent) {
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
