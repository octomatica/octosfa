// Cleanup of the access log (slice 7 В5): rows older than 24 months are deleted, daily and once at
// start, by a timer inside the API process like the retention of key copies (ADR-0042 п. 5). The
// policy of migration 0035 lets sfa_platform delete nothing younger.
import type { Logger } from "pino";

export const ACCESS_LOG_RETENTION_INTERVAL_MS = 24 * 60 * 60 * 1000;

export interface AccessLogRetentionDeps {
  logger: Pick<Logger, "info" | "error">;
  /** A failed run, for Sentry. */
  onError?: ((err: unknown) => void) | undefined;
  intervalMs?: number | undefined;
}

/** One run; resolves false if it failed (logged and reported). */
export async function deleteExpiredEntries(
  deleteExpired: () => Promise<number>,
  deps: AccessLogRetentionDeps,
): Promise<boolean> {
  try {
    const deleted = await deleteExpired();
    if (deleted > 0) {
      deps.logger.info({ event: "access_log.deleted", deleted }, "expired access log rows deleted");
    }
    return true;
  } catch (err) {
    deps.logger.error({ err, event: "access_log.retention_failed" }, "access log retention failed");
    deps.onError?.(err);
    return false;
  }
}

/** Starts the timer; the result stops it and waits for a run in progress. */
export function startAccessLogRetention(
  deleteExpired: () => Promise<number>,
  deps: AccessLogRetentionDeps,
): () => Promise<void> {
  let running: Promise<unknown> = Promise.resolve();
  let busy = false;
  const tick = () => {
    if (busy) return; // a slow run is never doubled
    busy = true;
    running = deleteExpiredEntries(deleteExpired, deps).finally(() => {
      busy = false;
    });
  };
  const timer = setInterval(tick, deps.intervalMs ?? ACCESS_LOG_RETENTION_INTERVAL_MS);
  timer.unref();
  tick();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
