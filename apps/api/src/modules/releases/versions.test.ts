// The version arithmetic and the cache of the minimum and latest version (task 7.6, ADR-0069 п. 4).
import { describe, expect, test, vi } from "vitest";
import { compareVersions, effectiveVersions, VERSIONS_TTL_MS, VersionCache } from "./versions.ts";

describe("compareVersions", () => {
  test.each([
    ["1.2.3", "1.2.3", 0],
    ["1.2.3", "1.10.0", -1],
    ["2.0.0", "1.99.99", 1],
    ["1.2.3+5", "1.2.3", 1],
    ["1.2.3", "1.2.3+1", -1],
  ])("%s vs %s", (a, b, expected) => {
    expect(compareVersions(a, b)).toBe(expected);
  });

  test("not a version is a programming error", () => {
    expect(() => compareVersions("1.2", "1.2.3")).toThrow("invalid app version: 1.2");
  });
});

describe("effectiveVersions: MIN_APP_VERSION is the floor", () => {
  test.each([
    [{ min: "1.1.0", latest: "1.2.0" }, "0.0.0", "1.1.0"],
    [{ min: "1.1.0", latest: "1.2.0" }, "1.4.0+12", "1.4.0+12"],
    [{ min: "1.4.0", latest: "1.4.0" }, "1.3.0+50", "1.4.0"],
    [{ min: undefined, latest: undefined }, "1.0.0", "1.0.0"],
  ])("%o with floor %s → %s", (stored, floor, min) => {
    expect(effectiveVersions(stored, floor)).toEqual({ min, latest: stored.latest });
  });
});

function clock() {
  let t = 0;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("VersionCache", () => {
  test("reads once a minute; concurrent requests share the read", async () => {
    const c = clock();
    const load = vi.fn(async () => ({ min: "1.1.0", latest: "1.2.0" }));
    const cache = new VersionCache(load, { floor: "0.0.0", now: c.now });
    const [a, b] = await Promise.all([cache.current(), cache.current()]);
    expect(a).toEqual({ min: "1.1.0", latest: "1.2.0" });
    expect(b).toBe(a);
    c.advance(VERSIONS_TTL_MS - 1);
    await cache.current();
    expect(load).toHaveBeenCalledTimes(1);
    c.advance(1);
    await cache.current();
    expect(load).toHaveBeenCalledTimes(2);
  });

  test("a failed read keeps the last versions, or the floor, and retries a minute later", async () => {
    const c = clock();
    const errors: unknown[] = [];
    const load = vi
      .fn<() => Promise<{ min?: string; latest?: string }>>()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ min: "1.1.0", latest: "1.2.0" })
      .mockRejectedValueOnce(new Error("down again"));
    const cache = new VersionCache(
      async () => {
        const v = await load();
        return { min: v.min, latest: v.latest };
      },
      { floor: "0.5.0", now: c.now, onError: (e) => errors.push(e) },
    );
    expect(await cache.current()).toEqual({ min: "0.5.0", latest: undefined });
    expect(await cache.current()).toEqual({ min: "0.5.0", latest: undefined });
    expect(load).toHaveBeenCalledTimes(1);
    c.advance(VERSIONS_TTL_MS);
    expect(await cache.current()).toEqual({ min: "1.1.0", latest: "1.2.0" });
    c.advance(VERSIONS_TTL_MS);
    expect(await cache.current()).toEqual({ min: "1.1.0", latest: "1.2.0" });
    expect(errors.map((e) => (e as Error).message)).toEqual(["down", "down again"]);
  });

  test("an invalidation reads again, and a read started before it is not kept", async () => {
    let release: (v: { min: string; latest: string }) => void = () => {};
    const load = vi
      .fn()
      .mockImplementationOnce(() => new Promise((resolve) => (release = resolve)))
      .mockResolvedValueOnce({ min: "2.0.0", latest: "2.0.0" })
      .mockResolvedValueOnce({ min: "3.0.0", latest: "3.0.0" });
    const cache = new VersionCache(load, { floor: "0.0.0", now: () => 0 });
    const stale = cache.current();
    cache.invalidate();
    expect(await cache.current()).toEqual({ min: "2.0.0", latest: "2.0.0" });
    release({ min: "1.0.0", latest: "1.0.0" });
    expect(await stale).toEqual({ min: "1.0.0", latest: "1.0.0" });
    expect(await cache.current()).toEqual({ min: "2.0.0", latest: "2.0.0" });
    cache.invalidate();
    expect(await cache.current()).toEqual({ min: "3.0.0", latest: "3.0.0" });
  });
});
