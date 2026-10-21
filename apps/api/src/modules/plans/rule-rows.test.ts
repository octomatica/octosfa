// Columns of a plan rule file (task 3.2, ADR-0039 п. 1): header, weekdays, dates, one-off visits,
// numbers and the errors of rows.
import { describe, expect, test } from "vitest";
import { FileError } from "../catalog/index.ts";
import { parseDate, parseWeekdays, ruleRows } from "./rule-rows.ts";

const table = (header: string[], ...rows: string[][]) => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe("cells", () => {
  test("weekdays as numbers, short and full names, any separator", () => {
    expect(parseWeekdays("4,1")).toEqual([1, 4]);
    expect(parseWeekdays("Mon Thu")).toEqual([1, 4]);
    expect(parseWeekdays("monday; FRIDAY / sun")).toEqual([1, 5, 7]);
    expect(parseWeekdays("1,1")).toEqual([1]);
    expect(parseWeekdays("8")).toBeUndefined();
    expect(parseWeekdays("Mo")).toBeUndefined();
    expect(parseWeekdays(" , ")).toBeUndefined();
  });

  test("dates as ISO or day.month.year", () => {
    expect(parseDate("2026-10-20")).toBe("2026-10-20");
    expect(parseDate("5.1.2027")).toBe("2027-01-05");
    expect(parseDate("31.02.2026")).toBeUndefined();
    expect(parseDate("10/20/2026")).toBeUndefined();
  });
});

describe("rows", () => {
  const header = [
    "User Email",
    "outlet_code",
    "weekdays",
    "cycle_weeks",
    "valid_from",
    "valid_to",
    "date",
    "template_key",
    "position",
    "active",
    "Comment",
  ];

  test("a repeating rule, a one-off visit and an inactive row", () => {
    const { rules, errors } = ruleRows(
      table(
        header,
        ["a@x.test", "O-1", "Mon, Thu", "2", "2026-10-19", "31.12.2026", "", "merch", "3", "", "x"],
        ["a@x.test", "O-2", "", "", "", "", "2026-10-21", "", "", "yes", ""],
        ["b@x.test", "O-1", "1", "", "", "", "", "", "", "false", ""],
      ),
    );
    expect(errors).toEqual([]);
    expect(rules).toEqual([
      {
        row: 2,
        email: "a@x.test",
        outletCode: "O-1",
        weekdays: [1, 4],
        cycleWeeks: 2,
        validFrom: "2026-10-19",
        validTo: "2026-12-31",
        templateKey: "merch",
        position: 3,
        active: true,
      },
      {
        row: 3,
        email: "a@x.test",
        outletCode: "O-2",
        weekdays: null,
        cycleWeeks: 1,
        validFrom: "2026-10-21",
        validTo: "2026-10-21",
        templateKey: null,
        position: null,
        active: true,
      },
      expect.objectContaining({ row: 4, active: false, validFrom: null }),
    ]);
  });

  test("errors name the row, the column as written and the code", () => {
    const { rules, errors, failed } = ruleRows(
      table(
        header,
        ["", "", "1", "", "", "", "", "", "", "", ""],
        ["a@x.test", "O-1", "Funday", "0", "", "", "", "", "-1", "maybe", ""],
        ["a@x.test", "O-1", "1", "", "2026-10-20", "2026-10-19", "", "", "", "", ""],
        ["a@x.test", "O-1", "", "", "2026-10-20", "", "2026-10-21", "", "", "", ""],
        ["a@x.test", "O-1", "1", "", "", "", "", "x".repeat(501), "", "", ""],
        ["a@x.test", "O-1", "", "", "", "", "20.13.2026", "", "", "", ""],
      ),
    );
    expect(rules).toEqual([]);
    expect(errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "User Email", "required"],
      [2, "outlet_code", "required"],
      [3, "weekdays", "invalid_weekdays"],
      [3, "cycle_weeks", "invalid_number"],
      [3, "position", "invalid_number"],
      [3, "active", "invalid_active"],
      [4, "valid_to", "invalid_date"],
      [5, "date", "weekdays_and_date"],
      [6, "template_key", "too_long"],
      [7, "date", "invalid_date"],
    ]);
    // The pair of each row in error that names one, for the import to leave as it is.
    expect(failed).toEqual(Array(5).fill({ email: "a@x.test", outletCode: "O-1" }));
  });

  test("a row without weekdays and date: required at the column the file has", () => {
    const { errors } = ruleRows(
      table(["user_email", "outlet_code", "date"], ["a@x.test", "O-1", ""]),
    );
    expect(errors).toEqual([
      { row: 2, column: "date", code: "required", message: expect.any(String) },
    ]);
  });

  test("a header that cannot be read refuses the whole file", () => {
    expect(() => ruleRows(table(["user_email", "weekdays"]))).toThrow(FileError);
    expect(() => ruleRows(table(["user_email", "outlet_code"]))).toThrow(/weekdays or date/);
    expect(() => ruleRows(table(["user_email", "outlet_code", "weekdays", "Weekdays"]))).toThrow(
      /twice/,
    );
  });
});
