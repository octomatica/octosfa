// The report screen (task 5.7, RFC-5 «Стандартные отчёты», ADR-0063 п. 4, ADR-0065 п. 6): filters
// of the screen and their URL, the body of a run, the layout of a pivot computed by the server,
// expansion of its groups by a new query, values in readable form, refusals of the API.
import type { components } from "@sfa/api-client";
import type {
  RelativeDate,
  ReportDefinition,
  ReportDimension,
  ReportFilter,
  ReportFilterCompare,
} from "@sfa/config";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";
import { ApiError } from "./errors";
import { dateText, durationText, NO_ANSWER } from "./visit-format";

type Schemas = components["schemas"];
export type ReportListEntry = Schemas["ReportListEntry"];
export type ReportResult = Schemas["ReportResult"];
export type ReportColumn = Schemas["ReportColumn"];
export type ReportRunInput = Schemas["ReportRunInput"];
export type ReportParam = ReportListEntry["missing_params"][number];
export type ReportSettings = Schemas["ReportSettings"];
export type ReportValue = ReportResult["rows"][number][number];

/** The views of a report as stored (`ReportListEntry.views` is an untyped object in OpenAPI). */
export const reportViews = (report: ReportListEntry) =>
  report.views as unknown as ReportDefinition[];

/** Choices of the parameters in the settings «Reports» (ADR-0066 п. 2), in the order of the form. */
export const REPORT_PARAM_LABELS: Record<ReportParam, string> = {
  get availability() {
    return t().reportSettings.params.availability;
  },
  get price() {
    return t().reportSettings.params.price;
  },
  get rrp() {
    return t().reportSettings.params.rrp;
  },
  get promo() {
    return t().reportSettings.params.promo;
  },
};

export const REPORT_PARAMS = Object.keys(REPORT_PARAM_LABELS) as ReportParam[];

// --- Filters of the screen ---------------------------------------------------------------------

export type PeriodPreset = RelativeDate["relative"];

export const PERIOD_PRESETS: Record<PeriodPreset, string> = {
  get today() {
    return t().reports.presets.today;
  },
  get last_7_days() {
    return t().reports.presets.last_7_days;
  },
  get last_30_days() {
    return t().reports.presets.last_30_days;
  },
  get this_month() {
    return t().reports.presets.this_month;
  },
  get prev_month() {
    return t().reports.presets.prev_month;
  },
};

/** Screen filters that narrow the rows: field of the catalog and the URL parameter. */
export const SCREEN_FIELDS = {
  chain: {
    field: "attr.outlet.chain",
    get label() {
      return t().reports.fields.chain;
    },
    outlet: true,
  },
  region: {
    field: "attr.outlet.region",
    get label() {
      return t().reports.fields.region;
    },
    outlet: true,
  },
  outlet: {
    field: "sys.outlet",
    get label() {
      return t().reports.fields.outlet;
    },
    outlet: true,
  },
  product: {
    field: "sys.product",
    get label() {
      return t().reports.fields.product;
    },
    outlet: false,
  },
  user: {
    field: "sys.user",
    get label() {
      return t().reports.fields.user;
    },
    outlet: false,
  },
  supervisor: {
    field: "sys.supervisor",
    get label() {
      return t().reports.fields.supervisor;
    },
    outlet: false,
  },
} as const;

export type ScreenField = keyof typeof SCREEN_FIELDS;
/** Filters by a person: not offered when names are hidden from the observer (ADR-0074 п. 4). */
const STAFF_SCREEN_FIELDS: readonly ScreenField[] = ["user", "supervisor"];
export const SCREEN_FIELD_KEYS = Object.keys(SCREEN_FIELDS) as ScreenField[];

/**
 * Filters of the report screen as they are in the URL, so a link opens the report with them
 * (RFC-5 «Сохранение и доступ»). Nothing set — the defaults of the report's definition.
 */
export interface ReportSearch {
  /** A relative period or `custom` with `from` and `to`. */
  period?: PeriodPreset | "custom" | undefined;
  from?: string | undefined;
  to?: string | undefined;
  /** The day of «active_on» (Promo). */
  date?: string | undefined;
  chain?: string | undefined;
  region?: string | undefined;
  outlet?: string | undefined;
  /** A SKU: only reports whose every view counts answers (task 5.10, ADR-0073 п. 4). */
  product?: string | undefined;
  user?: string | undefined;
  supervisor?: string | undefined;
  /** The photo report only (task 5.8): the question key of the photos. */
  question?: string | undefined;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined);
const isoDate = (v: unknown) => (typeof v === "string" && ISO_DATE.test(v) ? v : undefined);

/** Parses the search part of the URL; unknown and broken values are dropped. */
export function parseReportSearch(search: Record<string, unknown>): ReportSearch {
  const out: ReportSearch = {};
  const period = text(search.period);
  const from = isoDate(search.from);
  const to = isoDate(search.to);
  if (period === "custom") {
    if (from && to) Object.assign(out, { period, from, to });
  } else if (period && period in PERIOD_PRESETS) {
    out.period = period as PeriodPreset;
  }
  const date = isoDate(search.date);
  if (date) out.date = date;
  for (const key of [...SCREEN_FIELD_KEYS, "question"] as const) {
    const value = text(search[key]);
    if (value) out[key] = value.slice(0, 500);
  }
  return out;
}

/** Conditions of a definition, flattened (`all`, `any`, `not` opened). */
function conditions(filter: ReportFilter | undefined): ReportFilterCompare[] {
  if (filter === undefined) return [];
  if ("all" in filter) return filter.all.flatMap(conditions);
  if ("any" in filter) return filter.any.flatMap(conditions);
  if ("not" in filter) return conditions(filter.not);
  return [filter];
}

const viewConditions = (views: readonly ReportDefinition[]) =>
  views.flatMap((v) => conditions(v.filters));

/** Every view counts answers of questions: their rows have a SKU (ADR-0065 п. 2). */
const byAnswers = (views: readonly ReportDefinition[]) =>
  views.length > 0 &&
  views.every(
    (v) =>
      "metrics" in v &&
      (v.metrics ?? []).length > 0 &&
      (v.metrics ?? []).every((m) => m.field.startsWith("q.")),
  );

/** The first metric of a question in the views, for the choices of the SKU filter. */
const answerMetric = (views: readonly ReportDefinition[]) =>
  views
    .flatMap((v) => ("metrics" in v ? (v.metrics ?? []) : []))
    .find((m) => m.field.startsWith("q."));

/**
 * What the screen of a report offers: the period (unless the report is «on a date» — Promo), the
 * date of `active_on`, outlet filters (not with staff rows from `sys.last_sync_at`: that source
 * has no outlet, ADR-0065 п. 2), the SKU — only when every view counts answers; with `staffHidden`
 * (names hidden from the observer, ADR-0074 п. 4) — no filters by a person.
 */
export function screenOptions(views: readonly ReportDefinition[], staffHidden = false) {
  const all = viewConditions(views);
  const onDate = all.some((c) => c.op === "active_on");
  const byDate = all.some((c) => c.field === "sys.date");
  const staffRows = views.some(
    (v) => "metrics" in v && (v.metrics ?? []).some((m) => m.field === "sys.last_sync_at"),
  );
  return {
    period: byDate || !onDate,
    date: onDate,
    fields: SCREEN_FIELD_KEYS.filter(
      (k) =>
        !(staffRows && SCREEN_FIELDS[k].outlet) &&
        (k !== "product" || byAnswers(views)) &&
        !(staffHidden && STAFF_SCREEN_FIELDS.includes(k)),
    ),
  };
}

/** The default period of the report: the relative value of its first condition on `sys.date`. */
export function defaultPeriod(views: readonly ReportDefinition[]): PeriodPreset | undefined {
  const c = viewConditions(views).find((x) => x.field === "sys.date");
  const value = c?.value;
  if (value && typeof value === "object" && "relative" in value) return value.relative;
  return undefined;
}

/** The screen's filters in the body of a run (ADR-0065 п. 6); nothing set — the definition's. */
export function runFilters(search: ReportSearch): Omit<ReportRunInput, "view"> {
  const out: Omit<ReportRunInput, "view"> = {};
  if (search.period === "custom" && search.from && search.to) {
    out.period = { from: search.from, to: search.to };
  } else if (search.period && search.period !== "custom") {
    out.period = { from: { relative: search.period }, to: { relative: search.period } };
  }
  if (search.date) out.date = search.date;
  const compare: ReportFilterCompare[] = [];
  for (const key of SCREEN_FIELD_KEYS) {
    const value = search[key];
    if (value !== undefined) compare.push({ field: SCREEN_FIELDS[key].field, op: "eq", value });
  }
  if (compare.length === 1) out.filters = compare[0] as unknown as Record<string, unknown>;
  else if (compare.length > 1) out.filters = { all: compare };
  return out;
}

/** The screen filters a report does not take are dropped (a link from another report). */
export function applicableSearch(
  search: ReportSearch,
  options: ReturnType<typeof screenOptions>,
): ReportSearch {
  const out: ReportSearch = {};
  if (options.period && search.period) {
    out.period = search.period;
    if (search.period === "custom") Object.assign(out, { from: search.from, to: search.to });
  }
  if (options.date && search.date) out.date = search.date;
  for (const key of options.fields) if (search[key]) out[key] = search[key];
  return out;
}

/**
 * A definition listing the values of one screen field (its choices), as a table without metrics;
 * SKU — with the count of a question of the views (rows without metrics come from visits, which
 * have no SKU).
 */
export function choicesDefinition(
  field: ScreenField,
  views: readonly ReportDefinition[] = [],
): ReportDefinition {
  const metric = field === "product" ? answerMetric(views) : undefined;
  return {
    schema_version: 1,
    title: SCREEN_FIELDS[field].label,
    view: "table",
    rows: [SCREEN_FIELDS[field].field],
    ...(metric ? { metrics: [{ field: metric.field, agg: "count" as const }] } : {}),
    limit: 1000,
  } as ReportDefinition;
}

// --- Layout of the views -----------------------------------------------------------------------

/** Order of the views on the screen: KPI on top, the main table, other tables, charts below. */
export function screenOrder(views: readonly ReportDefinition[]): number[] {
  const rank = (i: number) => {
    const view = views[i]?.view;
    return view === "kpi" ? 0 : view === "chart" ? 3 : i === 0 ? 1 : 2;
  };
  return views.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b);
}

const dimField = (d: ReportDimension) => (typeof d === "string" ? d : d.field);

/** A pivot whose groups open one level at a time (RFC-5: expanding a group is a new query). */
export function expandable(
  view: ReportDefinition,
): view is Extract<ReportDefinition, { view: "pivot" }> {
  return view.view === "pivot" && view.rows.length > 1;
}

/**
 * The definition of level `level` of a pivot (0 — the first row dimension only) inside the group
 * `path` (values of the levels above): rows cut to `level + 1`, a condition per value of `path`,
 * sort keys of dimensions that are cut away dropped (the compiler refuses them).
 */
export function levelDefinition(
  view: Extract<ReportDefinition, { view: "pivot" }>,
  level: number,
  path: readonly ReportValue[],
): ReportDefinition {
  const rows = view.rows.slice(0, level + 1);
  const kept = new Set(rows.map(dimField));
  for (const c of view.columns ?? []) kept.add(dimField(c));
  const sort = view.sort?.filter((s) => "metric" in s || kept.has(s.field));
  const parts: ReportFilter[] = path.map((value, i) => ({
    field: dimField(view.rows[i] ?? ""),
    op: "eq",
    // An empty group cannot be opened (`expandableValue`), so the value is never null here.
    value: value ?? "",
  }));
  const filters =
    view.filters === undefined && parts.length === 0
      ? undefined
      : parts.length === 0
        ? view.filters
        : { all: [...(view.filters ? [view.filters] : []), ...parts] };
  const { sort: _sort, filters: _filters, ...rest } = view;
  return {
    ...rest,
    rows,
    ...(sort && sort.length > 0 ? { sort } : {}),
    ...(filters ? { filters } : {}),
  } as ReportDefinition;
}

/** A group with an empty value has no condition to open it by (the filter language has no null). */
export const expandableValue = (value: ReportValue) => value !== null && value !== "";

/** One line of a pivot on the screen. */
export interface PivotLine {
  /** Values of the row dimensions, as from the API. */
  path: ReportValue[];
  /** Cells by `cellKey(column value, metric)`. */
  cells: Record<string, ReportValue>;
}

/** A column group of a pivot: one value of the column dimension (or one group without it). */
export interface PivotGroup {
  value: string | null;
  label: string;
}

export interface PivotLayout {
  dims: ReportColumn[];
  /** The column dimension, if any. */
  across: ReportColumn | undefined;
  metrics: { index: number; column: ReportColumn }[];
  groups: PivotGroup[];
  lines: PivotLine[];
}

export const cellKey = (group: string | null, metric: number) => `${group ?? "\u0000"}|${metric}`;

/**
 * Lays out the long rows of a pivot (row dimensions, the column dimension, metrics — ADR-0065 п. 9)
 * as one line per group of row dimensions with a cell per value of the column dimension × metric.
 * `rowDims` — how many leading dimensions are rows; the next dimension, if any, goes across.
 */
export function pivotLayout(result: ReportResult, rowDims: number): PivotLayout {
  const dimCols = result.columns.filter((c) => c.kind === "dimension");
  const dims = dimCols.slice(0, rowDims);
  const across = dimCols[rowDims];
  const metrics = result.columns
    .map((column, index) => ({ column, index }))
    .filter((m) => m.column.kind === "metric");
  const acrossIndex = across ? result.columns.indexOf(across) : -1;
  const groups = new Map<string, PivotGroup>();
  const lines = new Map<string, PivotLine>();
  for (const row of result.rows) {
    const path = dims.map((_, i) => row[i] ?? null);
    const key = JSON.stringify(path);
    let line = lines.get(key);
    if (!line) {
      line = { path, cells: {} };
      lines.set(key, line);
    }
    const group = acrossIndex >= 0 ? (row[acrossIndex] as string | null) : null;
    const gKey = String(group);
    if (!groups.has(gKey))
      groups.set(gKey, {
        value: group,
        label: across ? dimensionText(across, group, result.labels) : "",
      });
    metrics.forEach((m, n) => {
      line.cells[cellKey(group, n)] = row[m.index] ?? null;
    });
  }
  const ordered = [...groups.values()];
  // The server sorts the rows; the values across are put in their own order (dates ascending).
  if (across) ordered.sort((a, b) => String(a.value ?? "￿").localeCompare(String(b.value ?? "￿")));
  return {
    dims,
    across,
    metrics: metrics.map(({ column, index }) => ({ column, index })),
    groups: ordered,
    lines: [...lines.values()],
  };
}

// --- Values ------------------------------------------------------------------------------------

const month = (date: Date) =>
  new Intl.DateTimeFormat(intlLocale(), {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  }).format(date);

/** A date of a dimension by its grain: `17 Oct 2026`, `Week of 12 Oct 2026`, `Oct 2026`. */
function dateByGrain(value: string, grain: ReportColumn["grain"]): string {
  if (grain === "month") return month(new Date(`${value}T00:00:00Z`));
  const day = dateText(value) ?? value;
  return grain === "week" ? t().reports.weekOf(day) : day;
}

/** A value of a dimension as people read it; empty — «Not set». */
export function dimensionText(
  column: Pick<ReportColumn, "type" | "grain" | "options">,
  value: ReportValue,
  labels: Record<string, string>,
): string {
  const texts = t().reports;
  if (value === null || value === "") return texts.notSet;
  if (typeof value === "boolean") return value ? texts.yes : texts.no;
  const v = String(value);
  switch (column.type) {
    case "user":
    case "outlet":
    case "product":
      return labels[v] ?? v;
    case "select":
    case "multiselect":
    case "question":
      return column.options?.[v] ?? v;
    case "date":
      return dateByGrain(v, column.grain);
    case "daterange": {
      const [from, to] = v.split("/");
      return `${dateText(from) ?? from} – ${dateText(to) ?? to}`;
    }
    case "visit_status":
      return texts.visitStatuses[v] ?? v;
    default:
      return v;
  }
}

const decimals = (n: number, max: number) =>
  n.toLocaleString(intlLocale(), { maximumFractionDigits: max, minimumFractionDigits: 0 });

/** A value of a metric as people read it; empty (nothing to count) — `—`. */
export function metricText(
  column: Pick<ReportColumn, "type" | "currency">,
  value: ReportValue,
  timeZone: string,
): string {
  if (value === null) return NO_ANSWER;
  if (typeof value === "boolean") return value ? t().reports.yes : t().reports.no;
  if (column.type === "datetime") {
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat(intlLocale(), {
      timeZone,
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(date);
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  switch (column.type) {
    case "percent":
      return `${decimals(n, 1)}%`;
    case "seconds":
      return durationText(Math.round(n));
    case "money":
      return column.currency ? `${decimals(n, 2)} ${column.currency}` : decimals(n, 2);
    case "integer":
      return decimals(n, 0);
    default:
      return decimals(n, 2);
  }
}

// --- Refusals ----------------------------------------------------------------------------------

export type RunRefusal =
  | { kind: "not_configured"; missing: ReportParam[] }
  | { kind: "too_heavy" }
  | { kind: "busy" }
  | { kind: "error"; message: string };

/** RFC-5 «Генерация SQL, права и лимиты». */

/** What a refused run means for the screen (ADR-0065 п. 8, ADR-0066 п. 3). */
export function runRefusal(err: unknown): RunRefusal {
  if (err instanceof ApiError) {
    const body = err.body as { code?: string; missing_params?: ReportParam[] } | undefined;
    if (body?.code === "report_not_configured")
      return { kind: "not_configured", missing: body.missing_params ?? [] };
    if (body?.code === "report_too_heavy") return { kind: "too_heavy" };
    if (body?.code === "report_busy") return { kind: "busy" };
    return { kind: "error", message: err.message };
  }
  return { kind: "error", message: t().errors.cannotReach };
}

// --- Charts ------------------------------------------------------------------------------------

export type ChartKind = Extract<ReportDefinition, { view: "chart" }>["chart"];

export interface ChartSeries {
  name: string;
  /** One value per category; empty — a gap. */
  data: (number | null)[];
}

export interface ChartData {
  categories: string[];
  series: ChartSeries[];
  /** The metric that defines the axis: its type and currency format the tooltip. */
  metric: ReportColumn | undefined;
}

const numeric = (v: ReportValue) => {
  if (v === null || typeof v === "boolean") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * The series of a chart view: categories — values of the axis dimension in the server's order;
 * with a series dimension — one series per its value (first metric), otherwise one per metric.
 */
export function chartData(result: ReportResult): ChartData {
  const layout = pivotLayout(result, 1);
  const categories = layout.lines.map((l) =>
    layout.dims[0] ? dimensionText(layout.dims[0], l.path[0] ?? null, result.labels) : "",
  );
  const series: ChartSeries[] = layout.across
    ? layout.groups.map((g) => ({
        name: g.label,
        data: layout.lines.map((l) => numeric(l.cells[cellKey(g.value, 0)] ?? null)),
      }))
    : layout.metrics.map((m, n) => ({
        name: m.column.label,
        data: layout.lines.map((l) => numeric(l.cells[cellKey(null, n)] ?? null)),
      }));
  return { categories, series, metric: layout.metrics[0]?.column };
}

// --- Link to the photo report ------------------------------------------------------------------

/**
 * The filters of the photo report for the photos of a line (the owner's choice in 5.7: «Promo»
 * shows the number of photos, a click opens the photo report): the outlet of the line and the
 * period of its promo, or the screen's period without one. `undefined` — the line has no outlet.
 */
export function photoReportSearch(
  layout: Pick<PivotLayout, "dims">,
  line: PivotLine,
  screen: ReportSearch,
): ReportSearch | undefined {
  const outletAt = layout.dims.findIndex((d) => d.type === "outlet");
  const outlet = line.path[outletAt];
  if (outletAt < 0 || typeof outlet !== "string") return undefined;
  const rangeAt = layout.dims.findIndex((d) => d.type === "daterange");
  const range = rangeAt >= 0 ? line.path[rangeAt] : undefined;
  if (typeof range === "string") {
    const [from, to] = range.split("/");
    if (from && to && ISO_DATE.test(from) && ISO_DATE.test(to))
      return { outlet, period: "custom", from, to };
  }
  const { period, from, to } = screen;
  return { outlet, ...(period ? { period } : {}), ...(period === "custom" ? { from, to } : {}) };
}
