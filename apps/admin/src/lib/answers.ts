// The report «Answers» (task 7.13, ADR-0087): its filters, the value of a row as in the visit card,
// the custom period of up to 93 days.
import { ANSWERS_MAX_DAYS, type ReportFilterCompare } from "@sfa/config";
import { t } from "@/i18n";
import { addDays } from "./photo-report";
import {
  type ReportColumn,
  type ReportResult,
  type ReportSearch,
  type ReportValue,
  runFilters,
  type ScreenField,
} from "./reports";
import { answerText, dateText, NO_ANSWER } from "./visit-format";

/** Filters of «Answers» besides the period and the question (В8); no supervisor. */
const ANSWERS_SCREEN_FIELDS: readonly ScreenField[] = [
  "chain",
  "region",
  "outlet",
  "product",
  "user",
];

/** What the screen of «Answers» offers; names hidden from the observer — no employee filter. */
export function answersOptions(staffHidden: boolean) {
  return {
    period: true,
    date: false,
    fields: ANSWERS_SCREEN_FIELDS.filter((f) => !(staffHidden && f === "user")),
  };
}

/** The screen's filters in the body of a run, with the question of the screen (`sys.question`). */
export function answersRunFilters(search: ReportSearch): ReturnType<typeof runFilters> {
  const out = runFilters(search);
  if (!search.question) return out;
  const question: ReportFilterCompare = { field: "sys.question", op: "eq", value: search.question };
  const current = out.filters as unknown as ReportFilterCompare | { all: ReportFilterCompare[] };
  const all = out.filters === undefined ? [] : "all" in current ? current.all : [current];
  const parts = [...all, question];
  return {
    ...out,
    filters: (parts.length === 1 ? question : { all: parts }) as unknown as Record<string, unknown>,
  };
}

/** Columns of a result by field: `answer.type` and `answer.visit` are data of the row. */
export function answersColumnIndex(result: Pick<ReportResult, "columns">) {
  const at = (field: string) => result.columns.findIndex((c) => c.field === field);
  return {
    question: at("sys.question"),
    product: at("sys.product"),
    value: at("answer.value"),
    type: at("answer.type"),
    visit: at("answer.visit"),
  };
}

/** «2 photos» of a photo question. */
export const photosText = (count: string) => (count === "1" ? "1 photo" : `${count} photos`);

/**
 * The value of a row as the visit card shows it (В8): Yes/No, a number, money with the currency,
 * a date, a period, options by label (the API joins a multiselect), the text, «N photos».
 */
export function answerValueText(
  value: ReportValue,
  type: ReportValue,
  column: Pick<ReportColumn, "currency">,
): string {
  if (value === null || value === "") return NO_ANSWER;
  const text = String(value);
  switch (type) {
    case "boolean":
      return answerText(text === "true");
    case "money":
      return answerText(text, { type: "money" }, column.currency);
    case "date":
      return dateText(text) ?? text;
    case "daterange": {
      const [from, to] = text.split("/");
      return answerText({ from, to }, { type: "daterange" });
    }
    case "photo":
      return photosText(text);
    default:
      return text;
  }
}

/** The last day the custom period may reach from `from`, and the first one before `to`. */
export function periodBounds(from: string | undefined, to: string | undefined) {
  return {
    maxTo: from ? addDays(from, ANSWERS_MAX_DAYS - 1) : undefined,
    minFrom: to ? addDays(to, -(ANSWERS_MAX_DAYS - 1)) : undefined,
  };
}

/** A custom period longer than 93 days (the API refuses it, RFC-5). */
export function periodTooLong(search: ReportSearch): boolean {
  if (search.period !== "custom" || !search.from || !search.to) return false;
  return addDays(search.from, ANSWERS_MAX_DAYS - 1) < search.to;
}

export const periodHint = () => t().reports.upToDays(ANSWERS_MAX_DAYS);
