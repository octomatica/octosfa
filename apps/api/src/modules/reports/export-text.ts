// Texts of an export (ADR-0076 п. 2): the lines of the sheet «Parameters» — the period and the
// filters of the view in words, with names instead of ids — and the name of the file, in the
// language of the request (ADR-0094 п. 8).
import type { RelativeDate, ReportFilter, ReportFilterCompare } from "@sfa/config";
import { messages } from "../../i18n/index.ts";
import type { ProjectCatalog } from "./catalog.ts";
import { relativePeriod } from "./dates.ts";

const OPS = (m: Messages): Record<ReportFilterCompare["op"], string> => ({
  eq: "=",
  neq: "≠",
  in: m.in,
  nin: m.notIn,
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  between: m.between,
  active_on: m.activeOn,
});

const RELATIVE = (m: Messages): Record<RelativeDate["relative"], string> => ({
  today: m.today,
  last_7_days: m.last7Days,
  last_30_days: m.last30Days,
  this_month: m.thisMonth,
  prev_month: m.prevMonth,
});

type Messages = ReturnType<typeof messages>["reportTexts"]["conditions"];

const isRelative = (v: unknown): v is RelativeDate =>
  typeof v === "object" && v !== null && "relative" in v;

/** Ids of users, outlets and SKU in a filter, for their names. */
export function filterIds(filter: ReportFilter | undefined): string[] {
  if (filter === undefined) return [];
  if ("all" in filter) return filter.all.flatMap(filterIds);
  if ("any" in filter) return filter.any.flatMap(filterIds);
  if ("not" in filter) return filterIds(filter.not);
  const values = Array.isArray(filter.value) ? filter.value : [filter.value];
  return values.filter((v): v is string => typeof v === "string" && UUID.test(v));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TextContext {
  catalog: ProjectCatalog;
  /** Today in the project's time zone: relative periods are shown with their days. */
  today: string;
  /** Names of users, outlets and SKU by id. */
  names: ReadonlyMap<string, string>;
}

function valueText(value: unknown, ctx: TextContext, options?: Record<string, string>): string {
  if (isRelative(value)) {
    const p = relativePeriod(value.relative, ctx.today);
    return `${RELATIVE(messages().reportTexts.conditions)[value.relative]} (${p.from} – ${p.to})`;
  }
  if (Array.isArray(value)) return value.map((v) => valueText(v, ctx, options)).join(", ");
  if (typeof value === "object" && value !== null && "from" in value && "to" in value) {
    const range = value as { from: unknown; to: unknown };
    const from = isRelative(range.from)
      ? relativePeriod(range.from.relative, ctx.today).from
      : valueText(range.from, ctx, options);
    const to = isRelative(range.to)
      ? relativePeriod(range.to.relative, ctx.today).to
      : valueText(range.to, ctx, options);
    return `${from} – ${to}`;
  }
  if (typeof value === "boolean") {
    const m = messages().reportTexts.conditions;
    return value ? m.yes : m.no;
  }
  const text = String(value);
  return ctx.names.get(text) ?? options?.[text] ?? text;
}

/** One condition in words: «Chain in Biedronka, Lidl». */
export function conditionText(filter: ReportFilter, ctx: TextContext): string {
  const m = messages().reportTexts.conditions;
  if ("all" in filter) return filter.all.map((f) => conditionText(f, ctx)).join(` ${m.and} `);
  if ("any" in filter) return `(${filter.any.map((f) => conditionText(f, ctx)).join(` ${m.or} `)})`;
  if ("not" in filter) return `${m.not} (${conditionText(filter.not, ctx)})`;
  const field = ctx.catalog.fields.get(filter.field);
  const label = field?.label ?? filter.field;
  return `${label} ${OPS(m)[filter.op]} ${valueText(filter.value, ctx, field?.options)}`;
}

/**
 * Lines «Period» (the conditions on `sys.date`) and «Filter» (every other condition of the top
 * level) of a view's filters; «Period: all dates» when the view has none.
 */
export function filterLines(
  filter: ReportFilter | undefined,
  ctx: TextContext,
): [string, string][] {
  const top = filter === undefined ? [] : "all" in filter ? filter.all : [filter];
  const isDate = (f: ReportFilter) => "field" in f && f.field === "sys.date";
  const dates = top.filter(isDate) as ReportFilterCompare[];
  const m = messages().reportTexts;
  const lines: [string, string][] = [];
  lines.push([
    m.export.period,
    dates.length === 0
      ? m.export.allDates
      : dates
          .map((d) =>
            d.op === "between" || d.op === "eq"
              ? valueText(d.value, ctx)
              : `${OPS(m.conditions)[d.op]} ${valueText(d.value, ctx)}`,
          )
          .join("; "),
  ]);
  for (const f of top.filter((f) => !isDate(f))) {
    lines.push([m.export.filter, conditionText(f, ctx)]);
  }
  return lines;
}

/** A file name without characters that file systems refuse, at most 120 characters. */
export function safeFileName(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return cleaned === "" ? "export" : cleaned;
}

/**
 * Names Excel refuses for a sheet besides the rules below; «Parameters» is our own sheet, in every
 * language of an export.
 */
const TAKEN_SHEETS = ["history", "parameters", "параметры"];

/**
 * Names of the sheets of views (ADR-0076 п. 6): the view's title when Excel takes it as a sheet
 * name (up to 31 characters, none of `: \ / ? * [ ]`, no apostrophe at either end, unique without
 * regard to case), otherwise «Data», «Data 2»… (in the language of the request) by the place of the
 * view on the screen.
 */
export function sheetNames(titles: readonly string[]): string[] {
  const used = new Set(TAKEN_SHEETS);
  const data = messages().reportTexts.export.data;
  const fits = (name: string) =>
    name !== "" &&
    name.length <= 31 &&
    !/[:\\/?*[\]\p{Cc}]/u.test(name) &&
    !name.startsWith("'") &&
    !name.endsWith("'") &&
    !used.has(name.toLowerCase());
  return titles.map((title, i) => {
    let name = title.replace(/\s+/g, " ").trim();
    if (!fits(name)) {
      name = data(i + 1);
      for (let n = i + 2; !fits(name); n++) name = data(n);
    }
    used.add(name.toLowerCase());
    return name;
  });
}
