// ADR-0124 п. 6, 7 (task L.3): which points of a batch are stored and which are skipped alone.
import { describe, expect, test } from "vitest";
import { type Bounds, correctedTime, type PointInput, skipReason } from "./rules.ts";

const DEVICE = new Date("2026-10-15T10:00:00Z");
/** The phone is 20 minutes behind the server (G-4). */
const BOUNDS: Bounds = {
  deviceTime: DEVICE,
  clockSkewMs: -20 * 60_000,
  oldest: new Date("2026-07-17T10:20:00Z"),
};
const POINT: PointInput = {
  id: "1f000000-0000-4000-8000-000000000001",
  source: "visit_start",
  lat: 52.23,
  lon: 21.01,
  accuracyM: 12.5,
  measuredAt: new Date("2026-10-15T09:30:00Z"),
  visitId: null,
};

describe("skipReason", () => {
  test("a point within every bound is stored", () => {
    expect(skipReason(POINT, BOUNDS)).toBeUndefined();
    expect(skipReason({ ...POINT, lat: -90, lon: 180, accuracyM: 0 }, BOUNDS)).toBeUndefined();
  });

  test("a source the server does not know is skipped, not a schema error", () => {
    expect(skipReason({ ...POINT, source: "nearby" }, BOUNDS)).toBe("source");
  });

  test.each([
    [90.0001, 0],
    [-91, 0],
    [0, 180.5],
    [0, -181],
    [Number.NaN, 0],
  ])("coordinates %s, %s are skipped", (lat, lon) => {
    expect(skipReason({ ...POINT, lat, lon }, BOUNDS)).toBe("coordinates");
  });

  test("a negative accuracy is skipped", () => {
    expect(skipReason({ ...POINT, accuracyM: -1 }, BOUNDS)).toBe("accuracy");
    expect(skipReason({ ...POINT, accuracyM: Number.NaN }, BOUNDS)).toBe("accuracy");
  });

  test("later than the device clock of the request by more than 10 minutes is skipped", () => {
    const at = (ms: number) => ({ ...POINT, measuredAt: new Date(DEVICE.getTime() + ms) });
    expect(skipReason(at(10 * 60_000), BOUNDS)).toBeUndefined();
    expect(skipReason(at(10 * 60_000 + 1), BOUNDS)).toBe("future");
  });

  test("older than the term on the server clock is skipped", () => {
    // 09:59:59 on the device is 10:19:59 on the server: one second before the oldest kept.
    const old = { ...POINT, measuredAt: new Date("2026-07-17T09:59:59Z") };
    expect(skipReason(old, BOUNDS)).toBe("expired");
    expect(
      skipReason({ ...old, measuredAt: new Date("2026-07-17T10:00:00Z") }, BOUNDS),
    ).toBeUndefined();
  });
});

test("the measurement moves by the skew of the device", () => {
  expect(correctedTime(POINT.measuredAt, BOUNDS.clockSkewMs).toISOString()).toBe(
    "2026-10-15T09:50:00.000Z",
  );
});
