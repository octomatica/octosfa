import { describe, expect, test } from "vitest";
import {
  countText,
  deletedText,
  monthsBefore,
  nextDeletionText,
  type PhotoRetention,
  reminderStep,
  reminderText,
  shorterText,
} from "./retention";

const retention = (date: string | null, started = false): PhotoRetention => ({
  months: 12,
  deletion_started: started,
  next_deletion: date === null ? null : { date, count: 1240 },
});

describe("the reminder before the first deletion (В3)", () => {
  test("3 months, 1 month, 2 weeks before; nothing earlier", () => {
    const r = retention("2027-01-15");
    expect(reminderStep(r, "2026-10-14")).toBeUndefined();
    expect(reminderStep(r, "2026-10-15")).toBe("3m");
    expect(reminderStep(r, "2026-12-14")).toBe("3m");
    expect(reminderStep(r, "2026-12-15")).toBe("1m");
    expect(reminderStep(r, "2026-12-31")).toBe("1m");
    expect(reminderStep(r, "2027-01-01")).toBe("2w");
    // Due already (the worker has not run yet): still the last step.
    expect(reminderStep(r, "2027-01-16")).toBe("2w");
  });

  test("none once deletion has started or with nothing to delete", () => {
    expect(reminderStep(retention("2027-01-15", true), "2027-01-10")).toBeUndefined();
    expect(reminderStep(retention(null), "2027-01-10")).toBeUndefined();
    expect(reminderText(retention(null))).toBe("");
  });

  test("texts", () => {
    expect(reminderText(retention("2027-01-15"))).toBe(
      "1 240 photos taken before 15 Jan 2026 will be deleted on 15 Jan 2027",
    );
    expect(nextDeletionText(retention("2027-01-15", true))).toBe(
      "Next deletion: 15 Jan 2027 — 1 240 photos",
    );
    expect(nextDeletionText(retention(null))).toBe("No photos to delete yet");
    expect(countText(1)).toBe("1 photo");
    expect(shorterText({ months: 1, shorter: true, soon: null, next_deletion: null })).toBe(
      "Photos will be kept 1 month after upload. No photo is deleted earlier than 14 days from now.",
    );
    expect(
      shorterText({
        months: 6,
        shorter: true,
        soon: null,
        next_deletion: { date: "2026-12-01", count: 30 },
      }),
    ).toBe(
      "Photos will be kept 6 months after upload. No photo is deleted earlier than 14 days from now. Next deletion: 1 Dec 2026 — 30 photos.",
    );
    expect(
      shorterText({
        months: 3,
        shorter: true,
        soon: { date: "2026-11-05", count: 2 },
        next_deletion: { date: "2026-11-05", count: 2 },
      }),
    ).toBe(
      "Photos will be kept 3 months after upload. 2 photos will be deleted on 5 Nov 2026. Deleted photos cannot be restored.",
    );
    expect(deletedText("2027-01-14T23:30:00Z", "Europe/Warsaw")).toBe(
      "Deleted by retention policy, 15 Jan 2027",
    );
  });

  test("months before a date keep the end of a shorter month", () => {
    expect(monthsBefore("2027-03-31", 1)).toBe("2027-02-28");
    expect(monthsBefore("2027-01-15", 12)).toBe("2026-01-15");
    expect(monthsBefore("2027-01-15", 3)).toBe("2026-10-15");
  });
});
