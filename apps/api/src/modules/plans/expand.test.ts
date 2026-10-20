// Expansion of plan rules (task 3.2, ADR-0039 п. 5): weekdays, cycles, date bounds, month and
// year ends, clock changes.
import { describe, expect, test } from "vitest";
import {
  addDays,
  type ExpandableRule,
  expand,
  isCalendarDate,
  isoWeekday,
  localDate,
  ownerOrder,
  ruleDates,
  windowOf,
} from "./expand.ts";

const rule = (over: Partial<ExpandableRule> = {}): ExpandableRule => ({
  id: "r1",
  userId: "u1",
  outletId: "o1",
  weekdays: [1, 4],
  cycleWeeks: 1,
  validFrom: "2026-10-01",
  validTo: null,
  templateKey: null,
  position: null,
  createdAt: new Date("2026-10-01T00:00:00Z"),
  ...over,
});

describe("calendar", () => {
  test("ISO weekday", () => {
    expect(isoWeekday("2026-10-19")).toBe(1); // Monday
    expect(isoWeekday("2026-10-25")).toBe(7); // Sunday
    expect(isoWeekday("1969-12-29")).toBe(1); // before the epoch
    expect(isoWeekday("2028-02-29")).toBe(2);
  });

  test("days are added across month, year and leap day", () => {
    expect(addDays("2026-10-31", 1)).toBe("2026-11-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  test("a calendar date is checked for its shape and existence", () => {
    expect(isCalendarDate("2026-10-20")).toBe(true);
    expect(isCalendarDate("2026-02-29")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(isCalendarDate("20.10.2026")).toBe(false);
  });

  test("today is the local date of the time zone, also around clock changes", () => {
    const instant = new Date("2026-10-19T22:30:00Z");
    expect(localDate("Europe/Warsaw", instant)).toBe("2026-10-20");
    expect(localDate("America/New_York", instant)).toBe("2026-10-19");
    // Europe moves the clocks back on 2026-10-25 at 01:00 UTC: 23:30 UTC is already the 26th.
    expect(localDate("Europe/Warsaw", new Date("2026-10-25T23:30:00Z"))).toBe("2026-10-26");
    expect(localDate("Europe/Warsaw", new Date("2026-10-25T00:30:00Z"))).toBe("2026-10-25");
    // Spring forward on 2026-03-29.
    expect(localDate("Europe/Warsaw", new Date("2026-03-28T23:30:00Z"))).toBe("2026-03-29");
  });
});

describe("dates of a rule", () => {
  test("weekdays inside the window", () => {
    expect(ruleDates(rule(), "2026-10-19", "2026-10-26")).toEqual([
      "2026-10-19",
      "2026-10-22",
      "2026-10-26",
    ]);
  });

  test("the week of a clock change has the same weekdays", () => {
    expect(ruleDates(rule({ weekdays: [7, 1] }), "2026-10-24", "2026-10-27")).toEqual([
      "2026-10-25",
      "2026-10-26",
    ]);
  });

  test("a cycle counts weeks from the week of valid_from", () => {
    // valid_from on a Thursday: its week (from Monday 2026-09-28) is week 0.
    const everyOther = rule({ weekdays: [1], cycleWeeks: 2, validFrom: "2026-10-01" });
    expect(ruleDates(everyOther, "2026-10-01", "2026-11-02")).toEqual(["2026-10-12", "2026-10-26"]);
    const third = rule({ weekdays: [3], cycleWeeks: 3, validFrom: "2026-12-28" });
    expect(ruleDates(third, "2026-12-28", "2027-02-01")).toEqual(["2026-12-30", "2027-01-20"]);
  });

  test("bounds of validity, across a month end", () => {
    const bounded = rule({
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      validFrom: "2026-10-30",
      validTo: "2026-11-02",
    });
    expect(ruleDates(bounded, "2026-10-25", "2026-11-10")).toEqual([
      "2026-10-30",
      "2026-10-31",
      "2026-11-01",
      "2026-11-02",
    ]);
  });

  test("a one-off visit is only on its date", () => {
    const once = rule({ weekdays: null, validFrom: "2026-10-21", validTo: "2026-10-21" });
    expect(ruleDates(once, "2026-10-19", "2026-10-26")).toEqual(["2026-10-21"]);
    expect(ruleDates(once, "2026-10-22", "2026-10-26")).toEqual([]);
  });

  test("a window before valid_from gives nothing", () => {
    expect(ruleDates(rule({ validFrom: "2026-11-01" }), "2026-10-19", "2026-10-26")).toEqual([]);
  });
});

describe("expansion", () => {
  test("one planned visit per user, outlet and day, owned by the first rule", () => {
    const early = rule({ id: "a", weekdays: [1], createdAt: new Date("2026-10-01T00:00:00Z") });
    const late = rule({ id: "b", weekdays: [1, 2], createdAt: new Date("2026-10-02T00:00:00Z") });
    const ordered = rule({ id: "c", weekdays: [2], position: 3, templateKey: "audit" });
    const visits = expand([late, early, ordered], () => ({ from: "2026-10-19", to: "2026-10-20" }));
    expect(visits).toEqual([
      {
        userId: "u1",
        outletId: "o1",
        date: "2026-10-19",
        ruleId: "a",
        templateKey: null,
        position: null,
      },
      {
        userId: "u1",
        outletId: "o1",
        date: "2026-10-20",
        ruleId: "c",
        templateKey: "audit",
        position: 3,
      },
    ]);
  });

  test("an outlet without a range gets nothing", () => {
    expect(expand([rule()], () => undefined)).toEqual([]);
  });

  test("owner order: position, then creation, then id", () => {
    const at = new Date("2026-10-01T00:00:00Z");
    expect(ownerOrder(rule({ position: 1 }), rule({ position: null }))).toBeLessThan(0);
    expect(ownerOrder(rule({ position: null }), rule({ position: 0 }))).toBeGreaterThan(0);
    expect(ownerOrder(rule({ position: 2 }), rule({ position: 1 }))).toBeGreaterThan(0);
    expect(
      ownerOrder(rule({ id: "a", createdAt: at }), rule({ id: "b", createdAt: at })),
    ).toBeLessThan(0);
    expect(
      ownerOrder(rule({ id: "b", createdAt: at }), rule({ id: "a", createdAt: at })),
    ).toBeGreaterThan(0);
    expect(ownerOrder(rule({ id: "a", createdAt: at }), rule({ id: "a", createdAt: at }))).toBe(0);
  });

  test("the window runs from the outlet's today to the later today + 7", () => {
    expect(windowOf("2026-10-20", "2026-10-20")).toEqual({ from: "2026-10-20", to: "2026-10-27" });
    expect(windowOf("2026-10-19", "2026-10-20")).toEqual({ from: "2026-10-19", to: "2026-10-27" });
    expect(windowOf("2026-10-21", "2026-10-20")).toEqual({ from: "2026-10-21", to: "2026-10-28" });
  });
});
