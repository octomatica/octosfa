// Meaning of the columns of a plan rule file (task 3.2, ADR-0039 п. 1). Pure: people, outlets and
// templates are checked against the project later (service.ts).
import {
  FileError,
  MAX_TEXT,
  normaliseHeader,
  parseBoolean,
  type Table,
} from "../catalog/index.ts";
import { isCalendarDate } from "./expand.ts";

/** Known columns in the order of the file template. Headers match ignoring case and spaces. */
export const PLAN_RULE_COLUMNS = [
  "user_email",
  "outlet_code",
  "weekdays",
  "cycle_weeks",
  "valid_from",
  "valid_to",
  "date",
  "template_key",
  "position",
  "active",
] as const;

type Column = (typeof PLAN_RULE_COLUMNS)[number];

/** Codes of row errors of a plan rule file; the admin shows them with the row number. */
export const PLAN_ROW_ERROR_CODES = [
  "required",
  "unknown_outlet",
  "inactive_outlet",
  "not_field_worker",
  "invalid_weekdays",
  "invalid_date",
  "invalid_number",
  "unknown_template",
  "invalid_active",
  "too_long",
  "weekdays_and_date",
] as const;

export type PlanRowErrorCode = (typeof PLAN_ROW_ERROR_CODES)[number];

export interface PlanRowError {
  row: number;
  /** Header of the column as written in the file; absent for an error of the whole row. */
  column?: string;
  code: PlanRowErrorCode;
  message: string;
}

/** Fields of a rule, from a file row or the admin form. */
export interface RuleFields {
  /** ISO days ascending; `null` — a one-off visit on `validFrom`. */
  weekdays: number[] | null;
  cycleWeeks: number;
  /** `null` — not given: today of the project, or kept by a re-import (ADR-0039 п. 2). */
  validFrom: string | null;
  validTo: string | null;
  templateKey: string | null;
  position: number | null;
}

/** A row of the file. */
export interface RuleRow extends RuleFields {
  row: number;
  email: string;
  outletCode: string;
  /** `false` — the row creates nothing, but its pair is in the file. */
  active: boolean;
}

const KNOWN = new Map<string, Column>(PLAN_RULE_COLUMNS.map((c) => [c, c]));
const REQUIRED: readonly Column[] = ["user_email", "outlet_code"];

const DAY_NAMES = new Map<string, number>(
  ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"].flatMap(
    (name, i) => [
      [name, i + 1],
      [name.slice(0, 3), i + 1],
    ],
  ),
);

/** Weekdays of a cell: `1,4`, `Mon Thu`, `monday;thursday`; `undefined` — not weekdays. */
export function parseWeekdays(value: string): number[] | undefined {
  const parts = value
    .toLowerCase()
    .split(/[\s,;/]+/)
    .filter((p) => p !== "");
  if (parts.length === 0) return undefined;
  const days = new Set<number>();
  for (const part of parts) {
    const day = /^[1-7]$/.test(part) ? Number(part) : DAY_NAMES.get(part);
    if (day === undefined) return undefined;
    days.add(day);
  }
  return [...days].sort((a, b) => a - b);
}

/** A date cell: `YYYY-MM-DD` or `DD.MM.YYYY`; `undefined` — not a calendar date. */
export function parseDate(value: string): string | undefined {
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const iso = dotted
    ? `${dotted[3]}-${dotted[2]?.padStart(2, "0")}-${dotted[1]?.padStart(2, "0")}`
    : value;
  return isCalendarDate(iso) ? iso : undefined;
}

function mapColumns(header: string[]): Map<Column, number> {
  const known = new Map<Column, number>();
  header.forEach((raw, index) => {
    const column = KNOWN.get(normaliseHeader(raw));
    if (!column) return; // unknown columns (notes, names) are allowed and ignored
    if (known.has(column))
      throw new FileError(`Column «${raw.trim()}» appears twice in the first row`);
    known.set(column, index);
  });
  const missing = REQUIRED.filter((c) => !known.has(c));
  if (missing.length > 0) {
    throw new FileError(`Required columns are missing: ${missing.join(", ")}`);
  }
  if (!known.has("weekdays") && !known.has("date")) {
    throw new FileError("Required columns are missing: weekdays or date");
  }
  return known;
}

/**
 * Rules of the file and the errors of its rows. A row with an error is skipped as a whole; the
 * other rows are imported. `failed` names the pair of each row with an error, when the row has
 * both cells: the import deactivates no rule of such a pair (ADR-0039 п. 2). Throws `FileError` if the
 * header does not allow reading any row.
 */
export function ruleRows(table: Table): {
  rules: RuleRow[];
  errors: PlanRowError[];
  failed: { email: string; outletCode: string }[];
} {
  const columns = mapColumns(table.header);
  const headerOf = (c: Column) => table.header[columns.get(c) ?? -1]?.trim() ?? c;
  const rules: RuleRow[] = [];
  const errors: PlanRowError[] = [];
  const failed: { email: string; outletCode: string }[] = [];

  for (const { row, cells } of table.rows) {
    const rowErrors: PlanRowError[] = [];
    const fail = (column: Column, code: PlanRowErrorCode, message: string) =>
      rowErrors.push({ row, column: headerOf(column), code, message });
    const cell = (c: Column): string => {
      const index = columns.get(c);
      const value = index === undefined ? "" : (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) {
        fail(c, "too_long", `At most ${MAX_TEXT} characters`);
        return "";
      }
      return value;
    };
    const date = (c: Column): string | null => {
      const value = cell(c);
      if (value === "") return null;
      const parsed = parseDate(value);
      if (parsed === undefined) fail(c, "invalid_date", "A date as YYYY-MM-DD or DD.MM.YYYY");
      return parsed ?? null;
    };
    const whole = (c: Column, min: number, max: number): number | null => {
      const value = cell(c);
      if (value === "") return null;
      const n = /^\d+$/.test(value) ? Number(value) : Number.NaN;
      if (!(n >= min && n <= max)) {
        fail(c, "invalid_number", `A whole number from ${min} to ${max}`);
        return null;
      }
      return n;
    };

    const email = cell("user_email");
    const outletCode = cell("outlet_code");
    if (email === "") fail("user_email", "required", "The email of the field worker is required");
    if (outletCode === "") fail("outlet_code", "required", "The outlet code is required");

    const weekdaysText = cell("weekdays");
    const oneOff = date("date");
    let weekdays: number[] | null = null;
    if (weekdaysText !== "") {
      const parsed = parseWeekdays(weekdaysText);
      if (!parsed) {
        fail("weekdays", "invalid_weekdays", "Days as 1-7 or Mon-Sun, separated by commas");
      } else weekdays = parsed;
    }
    const cycleWeeks = whole("cycle_weeks", 1, 52) ?? 1;
    let validFrom = date("valid_from");
    let validTo = date("valid_to");
    if (weekdaysText !== "" && oneOff !== null) {
      fail(
        "date",
        "weekdays_and_date",
        "Fill weekdays for a repeating visit or date for one visit, not both",
      );
    } else if (
      weekdaysText === "" &&
      oneOff === null &&
      !rowErrors.some((e) => e.code === "invalid_date")
    ) {
      fail(columns.has("weekdays") ? "weekdays" : "date", "required", "Fill weekdays or date");
    } else if (oneOff !== null) {
      if (validFrom !== null || validTo !== null) {
        fail("date", "weekdays_and_date", "A one-off visit has a date, not valid_from or valid_to");
      }
      validFrom = oneOff;
      validTo = oneOff;
    }
    if (validFrom !== null && validTo !== null && validTo < validFrom) {
      fail("valid_to", "invalid_date", "valid_to is before valid_from");
    }
    const templateKey = cell("template_key");
    const position = whole("position", 0, 1_000_000);
    const activeText = cell("active");
    let active = true;
    if (activeText !== "") {
      const value = parseBoolean(activeText);
      if (value === undefined) fail("active", "invalid_active", "Use true or false");
      else active = value;
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      if (email !== "" && outletCode !== "") failed.push({ email, outletCode });
    } else {
      rules.push({
        row,
        email,
        outletCode,
        weekdays,
        cycleWeeks,
        validFrom,
        validTo,
        templateKey: templateKey === "" ? null : templateKey,
        position,
        active,
      });
    }
  }
  return { rules, errors, failed };
}
