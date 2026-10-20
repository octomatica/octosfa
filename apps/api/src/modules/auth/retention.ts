// Retention of local database key copies (ADR-0042 п. 5): a timer inside the API process, every
// hour and once at start, like the daily plan expansion (ADR-0039 п. 6); it moves to the worker
// together with it. Issuing checks the same limits, so a copy past them is not given out before
// the next run either.
import type { Logger } from "pino";
import type { DbKeys } from "./db-keys.ts";

export const KEY_COPY_RETENTION_INTERVAL_MS = 60 * 60 * 1000;

export interface KeyCopyRetentionDeps {
  logger: Pick<Logger, "info" | "error">;
  /** A failed run, for Sentry. */
  onError?: ((err: unknown) => void) | undefined;
  intervalMs?: number | undefined;
}

/** One run; resolves false if it failed (logged and reported). */
export async function deleteExpiredCopies(
  keys: Pick<DbKeys, "deleteExpired">,
  deps: KeyCopyRetentionDeps,
): Promise<boolean> {
  try {
    const deleted = await keys.deleteExpired();
    if (deleted.stale + deleted.deactivated > 0) {
      deps.logger.info(
        { event: "auth.db_key_copies_deleted", ...deleted },
        "expired database key copies deleted",
      );
    }
    return true;
  } catch (err) {
    deps.logger.error({ err, event: "auth.db_key_retention_failed" }, "key copy retention failed");
    deps.onError?.(err);
    return false;
  }
}

/** Starts the timer; the result stops it and waits for a run in progress. */
export function startKeyCopyRetention(
  keys: Pick<DbKeys, "deleteExpired">,
  deps: KeyCopyRetentionDeps,
): () => Promise<void> {
  let running: Promise<unknown> = Promise.resolve();
  let busy = false;
  const tick = () => {
    if (busy) return; // a slow run is never doubled
    busy = true;
    running = deleteExpiredCopies(keys, deps).finally(() => {
      busy = false;
    });
  };
  const timer = setInterval(tick, deps.intervalMs ?? KEY_COPY_RETENTION_INTERVAL_MS);
  timer.unref();
  tick();
  return async () => {
    clearInterval(timer);
    await running;
  };
}
