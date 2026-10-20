// The daily expansion of the visit plan (ADR-0039 п. 6): a timer inside the API process, every hour
// and once at start. The expansion writes only changes, so most runs write nothing; after a local
// midnight a run adds the new last day of the window.
import type { Logger } from "pino";

/** Every hour: a new local day reaches the window of every time zone within an hour. */
export const EXPANSION_INTERVAL_MS = 60 * 60 * 1000;

export interface PlanSchedulerDeps {
  /** Projects to expand. */
  projects(): Promise<{ id: string; tenantId: string; timezone: string }[]>;
  /** Expands one project. */
  expand(project: { id: string; tenantId: string; timezone: string }): Promise<{
    created: number;
    changed: number;
    removed: number;
  }>;
  logger: Pick<Logger, "info" | "error">;
  /** A failed project, for Sentry. */
  onError?: ((err: unknown, project: { id: string; tenantId: string }) => void) | undefined;
  intervalMs?: number | undefined;
}

/**
 * One run over every project. A failed project is logged and reported, the others still run.
 * Resolves with the number of failed projects.
 */
export async function expandAll(deps: PlanSchedulerDeps): Promise<number> {
  let failed = 0;
  let projects: Awaited<ReturnType<PlanSchedulerDeps["projects"]>>;
  try {
    projects = await deps.projects();
  } catch (err) {
    deps.logger.error(
      { err, event: "plan.expand_failed" },
      "visit plan expansion: projects not listed",
    );
    return 1;
  }
  for (const project of projects) {
    try {
      const result = await deps.expand(project);
      if (result.created + result.changed + result.removed > 0) {
        deps.logger.info(
          { event: "plan.expanded", project_id: project.id, ...result },
          "visit plan expanded",
        );
      }
    } catch (err) {
      failed++;
      deps.logger.error(
        { err, event: "plan.expand_failed", project_id: project.id },
        "visit plan expansion failed",
      );
      deps.onError?.(err, project);
    }
  }
  return failed;
}

/** Starts the timer; the result stops it and waits for a run in progress. */
export function startPlanScheduler(deps: PlanSchedulerDeps): () => Promise<void> {
  let running: Promise<unknown> = Promise.resolve();
  let busy = false;
  const tick = () => {
    if (busy) return; // a slow run is never doubled
    busy = true;
    running = expandAll(deps).finally(() => {
      busy = false;
    });
  };
  const timer = setInterval(tick, deps.intervalMs ?? EXPANSION_INTERVAL_MS);
  timer.unref();
  tick();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
