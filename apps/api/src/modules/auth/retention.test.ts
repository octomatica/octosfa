// Hourly retention of key copies (ADR-0042 п. 5): a failed run is logged and reported, runs are
// never doubled, stop waits for the run in progress.
import { describe, expect, test, vi } from "vitest";
import { deleteExpiredCopies, startKeyCopyRetention } from "./retention.ts";

const logger = () => ({ info: vi.fn(), error: vi.fn() });

describe("retention run", () => {
  test("deleted copies are logged with their reasons; nothing deleted — no line", async () => {
    const log = logger();
    expect(
      await deleteExpiredCopies(
        { deleteExpired: async () => ({ stale: 2, deactivated: 1 }) },
        { logger: log },
      ),
    ).toBe(true);
    expect(log.info.mock.calls[0]?.[0]).toEqual({
      event: "auth.db_key_copies_deleted",
      stale: 2,
      deactivated: 1,
    });
    const quiet = logger();
    await deleteExpiredCopies(
      { deleteExpired: async () => ({ stale: 0, deactivated: 0 }) },
      { logger: quiet },
    );
    expect(quiet.info).not.toHaveBeenCalled();
  });

  test("a failure is logged and reported", async () => {
    const log = logger();
    const onError = vi.fn();
    const boom = new Error("boom");
    expect(
      await deleteExpiredCopies(
        {
          deleteExpired: async () => {
            throw boom;
          },
        },
        { logger: log, onError },
      ),
    ).toBe(false);
    expect(onError).toHaveBeenCalledWith(boom);
    expect(log.error.mock.calls[0]?.[0]).toMatchObject({ event: "auth.db_key_retention_failed" });
  });
});

describe("retention timer", () => {
  test("runs at start and every interval, never doubled; stop waits for the run", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => {};
      const deleteExpired = vi.fn(
        () =>
          new Promise<{ stale: number; deactivated: number }>((resolve) => {
            release = () => resolve({ stale: 0, deactivated: 0 });
          }),
      );
      const stop = startKeyCopyRetention({ deleteExpired }, { logger: logger(), intervalMs: 1000 });
      expect(deleteExpired).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(3000); // the first run is still going
      expect(deleteExpired).toHaveBeenCalledTimes(1);
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(deleteExpired).toHaveBeenCalledTimes(2);
      let stopped = false;
      const stopping = stop().then(() => {
        stopped = true;
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(stopped).toBe(false);
      release();
      await stopping;
      await vi.advanceTimersByTimeAsync(5000);
      expect(deleteExpired).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
