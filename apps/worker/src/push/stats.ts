// Metrics of push (ADR-0116 п. 11, ADR-0117 п. 6): counters in memory, written to the log as one
// line every few minutes when something happened — the worker has no metrics endpoint, and the log
// of staging is where the owner looks. Counters only: no tokens, no users, no texts.
import type { Logger } from "pino";

export type PushCounter =
  | "queued"
  | "sent"
  | "skipped"
  | "unregistered"
  | "outbox_expired"
  | "outbox_dropped"
  | "job_expired"
  | "retried"
  | "failed";

export interface PushStats {
  add(counter: PushCounter, n?: number): void;
  /** An error answer of FCM by its code (`UNAVAILABLE`, `QUOTA_EXCEEDED`, …). */
  error(code: string): void;
  /** Counters since the last flush; resets them. */
  flush(): { counters: Partial<Record<PushCounter, number>>; errors: Record<string, number> };
}

export function createPushStats(): PushStats {
  let counters: Partial<Record<PushCounter, number>> = {};
  let errors: Record<string, number> = {};
  return {
    add(counter, n = 1) {
      if (n > 0) counters[counter] = (counters[counter] ?? 0) + n;
    },
    error(code) {
      errors[code] = (errors[code] ?? 0) + 1;
    },
    flush() {
      const out = { counters, errors };
      counters = {};
      errors = {};
      return out;
    },
  };
}

/** Writes the counters every `intervalMs` (and on stop) when any is above zero. */
export function startStatsLog(stats: PushStats, logger: Logger, intervalMs = 300_000) {
  const write = () => {
    const { counters, errors } = stats.flush();
    if (Object.keys(counters).length + Object.keys(errors).length === 0) return;
    logger.info({ ...counters, fcm_errors: errors }, "push: stats");
  };
  const timer = setInterval(write, intervalMs);
  timer.unref();
  return {
    stop() {
      clearInterval(timer);
      write();
    },
  };
}
