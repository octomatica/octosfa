// The report «Answers» (task 7.13, ADR-0087): filters of its screen, values as in the visit card,
// the custom period of up to 93 days.
import { describe, expect, test } from "vitest";
import {
  answersColumnIndex,
  answersOptions,
  answersRunFilters,
  answerValueText,
  periodBounds,
  periodTooLong,
  photosText,
} from "./answers";

describe("filters", () => {
  test("period, chain, region, outlet, SKU, employee — no supervisor; no employee if names hidden", () => {
    expect(answersOptions(false)).toEqual({
      period: true,
      date: false,
      fields: ["chain", "region", "outlet", "product", "user"],
    });
    expect(answersOptions(true).fields).toEqual(["chain", "region", "outlet", "product"]);
  });

  test("the question joins the other filters by all", () => {
    expect(answersRunFilters({})).toEqual({});
    expect(answersRunFilters({ question: "on_shelf" })).toEqual({
      filters: { field: "sys.question", op: "eq", value: "on_shelf" },
    });
    expect(answersRunFilters({ question: "q", chain: "Lidl", period: "this_month" })).toEqual({
      period: { from: { relative: "this_month" }, to: { relative: "this_month" } },
      filters: {
        all: [
          { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
          { field: "sys.question", op: "eq", value: "q" },
        ],
      },
    });
    expect(answersRunFilters({ question: "q", chain: "Lidl", user: "u" }).filters).toEqual({
      all: [
        { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
        { field: "sys.user", op: "eq", value: "u" },
        { field: "sys.question", op: "eq", value: "q" },
      ],
    });
  });
});

describe("values", () => {
  const column = { currency: "PLN" };
  test("as in the visit card, by the type of the row", () => {
    expect(answerValueText("true", "boolean", column)).toBe("Yes");
    expect(answerValueText("false", "boolean", column)).toBe("No");
    expect(answerValueText("12.50", "money", column)).toBe("12.50 PLN");
    expect(answerValueText("12.50", "money", { currency: null })).toBe("12.50");
    expect(answerValueText("3", "number", column)).toBe("3");
    expect(answerValueText("2026-11-30", "date", column)).toBe("30 Nov 2026");
    expect(answerValueText("2026-10-10/2026-10-20", "daterange", column)).toBe(
      "From 10 Oct 2026 to 20 Oct 2026",
    );
    expect(answerValueText("Poster, Wobbler", "multiselect", column)).toBe("Poster, Wobbler");
    expect(answerValueText("2", "photo", column)).toBe("2 photos");
    expect(answerValueText(null, "text", column)).toBe("—");
    expect(photosText("1")).toBe("1 photo");
  });

  test("columns are found by field", () => {
    const columns = ["sys.question", "sys.product", "answer.value", "answer.type", "answer.visit"];
    expect(answersColumnIndex({ columns: columns.map((field) => ({ field })) as never })).toEqual({
      question: 0,
      product: 1,
      value: 2,
      type: 3,
      visit: 4,
    });
  });
});

describe("the custom period", () => {
  test("ends at most 93 days apart, both days included", () => {
    expect(periodBounds("2026-07-15", "2026-10-15")).toEqual({
      maxTo: "2026-10-15",
      minFrom: "2026-07-15",
    });
    expect(periodBounds(undefined, undefined)).toEqual({ maxTo: undefined, minFrom: undefined });
    expect(periodTooLong({ period: "custom", from: "2026-07-15", to: "2026-10-15" })).toBe(false);
    expect(periodTooLong({ period: "custom", from: "2026-07-14", to: "2026-10-15" })).toBe(true);
    expect(periodTooLong({ period: "last_30_days" })).toBe(false);
  });
});
