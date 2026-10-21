// The daily expansion timer (ADR-0039 п. 6): every project, failures isolated and reported, no
// doubled runs, stop waits for the run in progress.
import { describe, expect, test, vi } from "vitest";
import { expandAll, startPlanScheduler } from "./scheduler.ts";

const project = (id: string) => ({ id, tenantId: "t", timezone: "Europe/Warsaw" });
const logger = () => ({ info: vi.fn(), error: vi.fn() });

describe("one run", () => {
  test("a failed project is logged and reported, the others still expand", async () => {
    const log = logger();
    const onError = vi.fn();
    const expanded: string[] = [];
    const failed = await expandAll({
      projects: async () => [project("a"), project("b"), project("c")],
      expand: async (p) => {
        if (p.id === "b") throw new Error("boom");
        expanded.push(p.id);
        return { created: p.id === "a" ? 1 : 0, changed: 0, removed: 0 };
      },
      logger: log,
      onError,
    });
    expect(failed).toBe(1);
    expect(expanded).toEqual(["a", "c"]);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), project("b"));
    // Only a project with changes is logged as expanded.
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info.mock.calls[0]?.[0]).toMatchObject({ event: "plan.expanded", project_id: "a" });
    expect(log.error.mock.calls[0]?.[0]).toMatchObject({
      event: "plan.expand_failed",
      project_id: "b",
    });
  });

  test("projects that cannot be listed: one failure, nothing expanded", async () => {
    const log = logger();
    const expand = vi.fn();
    expect(
      await expandAll({
        projects: async () => {
          throw new Error("db down");
        },
        expand,
        logger: log,
      }),
    ).toBe(1);
    expect(expand).not.toHaveBeenCalled();
    expect(log.error).toHaveBeenCalledTimes(1);
  });
});

describe("timer", () => {
  test("runs at start and every interval, never twice at once; stop waits", async () => {
    vi.useFakeTimers();
    try {
      let release: () => void = () => {};
      let runs = 0;
      const stop = startPlanScheduler({
        projects: async () => [project("a")],
        expand: () => {
          runs++;
          return new Promise((resolve) => {
            release = () => resolve({ created: 0, changed: 0, removed: 0 });
          });
        },
        logger: logger(),
        intervalMs: 1000,
      });
      await vi.advanceTimersByTimeAsync(0);
      expect(runs).toBe(1);
      // The first run is still going: the next tick is skipped.
      await vi.advanceTimersByTimeAsync(1000);
      expect(runs).toBe(1);
      release();
      await vi.advanceTimersByTimeAsync(1000);
      expect(runs).toBe(2);
      const stopped = stop();
      release();
      await stopped;
      await vi.advanceTimersByTimeAsync(5000);
      expect(runs).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
