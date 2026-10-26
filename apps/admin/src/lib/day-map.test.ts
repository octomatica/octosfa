import { describe, expect, test } from "vitest";
import {
  daySummary,
  dayText,
  isDay,
  type LocationDay,
  logDisabled,
  pointKind,
  pointRows,
  sourceText,
  todayIn,
} from "./day-map";
import { ApiError } from "./errors";

const point = (n: number, over: Partial<LocationDay["points"][number]> = {}) => ({
  id: `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  source: "day_map",
  lat: 54.37,
  lon: 18.6,
  accuracy_m: 12.4,
  measured_at: "2026-10-24T06:12:00.000Z",
  visit_id: null,
  ...over,
});

const VISIT = "0e000000-0000-4000-8000-000000000001";

const day = (points: LocationDay["points"]): LocationDay => ({
  user_id: "0c000000-0000-4000-8000-000000000001",
  date: "2026-10-24",
  timezone: "Europe/Warsaw",
  points,
  truncated: false,
});

describe("day map", () => {
  test("sources map to the four marks; a task photo is a photo, an unknown one is other", () => {
    expect(
      ["visit_start", "visit_finish", "photo", "task_photo", "day_map", "nearby"].map(pointKind),
    ).toEqual(["start", "finish", "photo", "photo", "map", "other"]);
    expect(sourceText("task_photo")).toBe("Task photo");
    // A newer app may send a source the admin does not know yet: shown as sent.
    expect(sourceText("nearby")).toBe("nearby");
  });

  test("rows are numbered by time, in the project's zone, with the outlet of a known visit", () => {
    const rows = pointRows(
      day([
        point(1),
        point(2, {
          source: "visit_start",
          visit_id: VISIT,
          measured_at: "2026-10-24T07:03:00.000Z",
          accuracy_m: 180.6,
        }),
        point(3, { source: "photo", visit_id: "0e000000-0000-4000-8000-000000000009" }),
      ]),
      [
        {
          id: VISIT,
          outlet: { name: "Żabka", address: "ul. Grunwaldzka 12" },
        } as never,
      ],
    );
    expect(rows.map((r) => [r.n, r.time, r.kind, r.source, r.accuracy, r.low])).toEqual([
      [1, "08:12", "map", "Map in the app", 12, false],
      [2, "09:03", "start", "Visit start", 181, true],
      [3, "08:12", "photo", "Photo", 12, false],
    ]);
    expect(rows[1]).toMatchObject({ place: "Żabka · ul. Grunwaldzka 12", visitId: VISIT });
    // The visit has not reached the server: no place and no link.
    expect(rows[2]?.place).toBeUndefined();
    expect(rows[2]?.visitId).toBeUndefined();
    // An outlet without an address is its name alone.
    const named = pointRows(day([point(4, { visit_id: VISIT })]), [
      { id: VISIT, outlet: { name: "Lidl", address: null } } as never,
    ]);
    expect(named[0]?.place).toBe("Lidl");
  });

  test("the summary counts the points and their time span", () => {
    const rows = pointRows(
      day([point(1), point(2, { measured_at: "2026-10-24T14:30:00.000Z" })]),
      [],
    );
    expect(daySummary(rows)).toBe("2 points · 08:12–16:30");
    expect(daySummary(rows.slice(0, 1))).toBe("1 point · 08:12");
    expect(daySummary([])).toBe("No points");
  });

  test("today is the day of the project's zone", () => {
    const late = new Date("2026-10-24T22:30:00.000Z");
    expect(todayIn("Europe/Warsaw", late)).toBe("2026-10-25");
    expect(todayIn("America/New_York", late)).toBe("2026-10-24");
    expect(dayText("2026-10-24", "en-GB")).toBe("Sat, 24 Oct 2026");
  });

  test("only 403 location_log_disabled means the log is off", () => {
    const off = {
      statusCode: 403,
      error: "Forbidden",
      message: "off",
      code: "location_log_disabled",
    };
    expect(logDisabled(new ApiError(403, "off", off))).toBe(true);
    expect(logDisabled(new ApiError(403, "Forbidden", { statusCode: 403 }))).toBe(false);
    expect(logDisabled(new ApiError(404, "Not found"))).toBe(false);
    expect(logDisabled(new Error("network"))).toBe(false);
    expect(logDisabled(null)).toBe(false);
  });

  test("a day in the address is YYYY-MM-DD", () => {
    expect(isDay("2026-10-24")).toBe(true);
    expect(isDay("24.10.2026")).toBe(false);
    expect(isDay(20261024)).toBe(false);
  });
});
