// ADR-0122 п. 8, scenario A-5: questions per user per day and per client per month.
import { describe, expect, test } from "vitest";
import { QuestionLimiter } from "./limits.ts";

function limiter(start: string) {
  let now = new Date(start);
  const l = new QuestionLimiter({ userDaily: 2, clientMonthly: 3 }, () => now);
  return { l, at: (iso: string) => (now = new Date(iso)) };
}

describe("QuestionLimiter", () => {
  test("a user: the limit of the day, again the next day (UTC)", () => {
    const { l, at } = limiter("2026-10-25T10:00:00Z");
    expect(l.take("u", undefined)).toBeUndefined();
    expect(l.take("u", undefined)).toBeUndefined();
    expect(l.take("u", undefined)).toBe("user");
    expect(l.take("other", undefined)).toBeUndefined();
    at("2026-10-26T00:00:00Z");
    expect(l.take("u", undefined)).toBeUndefined();
  });

  test("a client: the limit of the month over its users, again the next month", () => {
    const { l, at } = limiter("2026-10-25T10:00:00Z");
    expect(l.take("a", "t")).toBeUndefined();
    expect(l.take("b", "t")).toBeUndefined();
    expect(l.take("c", "t")).toBeUndefined();
    expect(l.take("d", "t")).toBe("client");
    expect(l.take("d", "other")).toBeUndefined();
    at("2026-11-01T00:00:00Z");
    expect(l.take("d", "t")).toBeUndefined();
  });

  test("a refused question counts for neither", () => {
    const { l } = limiter("2026-10-25T10:00:00Z");
    l.take("a", "t");
    l.take("a", "t");
    expect(l.take("a", "t")).toBe("user");
    // The client still has one question left: the refused one did not count.
    expect(l.take("b", "t")).toBeUndefined();
    expect(l.take("c", "t")).toBe("client");
    // Nor did the refusal of the client count for the user.
    expect(l.take("c", undefined)).toBeUndefined();
  });

  test("counters of past periods are swept once there are many", () => {
    const { l, at } = limiter("2026-10-25T10:00:00Z");
    for (let i = 0; i <= 10_000; i++) l.take(`u${i}`, undefined);
    at("2026-10-26T10:00:00Z");
    l.take("u0", undefined);
    l.take("u0", undefined);
    // Swept and counted again from the new day.
    expect(l.take("u0", undefined)).toBe("user");
  });
});
