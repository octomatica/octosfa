// The home page of a project (task 5.10, RFC-5 «Главная страница проекта», ADR-0073): tiles of the
// current month against the same days of the previous one, two charts and «Needs attention». Every
// number is a run of the compiler over a view of a standard report of the project, so a click
// opens that report with the same filter and the same figures; only the staff without a sync and
// the overdue tasks are lists read from the marts (Г13).
import type {
  ReportDefinition,
  ReportFilter,
  ReportMetric,
  ReportRange,
  TemplateParam,
} from "@sfa/config";
import {
  and,
  asc,
  dimOutlet,
  dimProduct,
  dimUser,
  eq,
  factPlan,
  factTask,
  inArray,
  isNull,
  or,
  type SQL,
  sql,
  type Transaction,
} from "@sfa/db";
import { addDays, type Period } from "./dates.ts";
import type { ScreenFilters } from "./screen.ts";

/** Tiles of the home page, in their order (В5). */
export const HOME_TILES = ["plan_completion", "oos", "visits", "photos"] as const;
export type HomeTileKey = (typeof HOME_TILES)[number];

/** RFC-5: a user without a sync longer than this is in «Needs attention». */
export const NO_SYNC_HOURS = 24;
/** Г13: OOS of a SKU grew by this many percentage points week to week. */
export const OOS_GROWTH_PP = 10;
/** Г13: fewer answers in either week are noise. */
export const OOS_MIN_ANSWERS = 5;
/** Rows of each rule at most; the screen shows 10 and «Show all». */
export const ATTENTION_LIMIT = 100;

const MOBILE_ROLES = ["field_worker", "supervisor"] as const;

/** A tile's state: `not_configured` — its question is not chosen; `unavailable` — refused (busy). */
export type HomeState = "ok" | "not_configured" | "unavailable";

export interface HomeTile {
  key: HomeTileKey;
  /** The standard report the tile opens; `null` — not in the project (a removed template). */
  reportId: string | null;
  /** The current month up to today; `null` — no data or not available. */
  value: number | null;
  /** The same days of the previous month. */
  previous: number | null;
  state: HomeState;
}

export interface HomePoint {
  /** `YYYY-MM-DD`: the day, or the Monday of the week. */
  date: string;
  value: number | null;
}

export interface HomeChart {
  reportId: string | null;
  period: Period;
  points: HomePoint[];
  state: HomeState;
}

export type AttentionItem =
  | {
      kind: "no_sync";
      userId: string;
      name: string;
      /** `null` — never synchronised. */
      lastSyncAt: string | null;
    }
  | {
      kind: "task_overdue";
      taskId: string;
      assigneeId: string;
      assigneeName: string;
      outletId: string;
      outletName: string;
      dueDate: string;
    }
  | {
      kind: "oos_growth";
      productId: string;
      name: string;
      /** OOS share of the last 7 days, 0–100. */
      share: number;
      /** Of the 7 days before. */
      previous: number;
    };

export interface HomeAttention {
  items: AttentionItem[];
  /** The OOS rule: `not_configured` — no availability question; `unavailable` — refused (busy). */
  oosState: HomeState;
  /** The availability report: an OOS row opens it for the last 7 days. */
  oosReportId: string | null;
  /** The last 7 days of OOS rows. */
  oosPeriod: Period;
  /** The team activity report: a sync row opens it for the user today. */
  activityReportId: string | null;
}

export interface ProjectHome {
  today: string;
  /** From the 1st of the month to today. */
  period: Period;
  /** The same days of the previous month (to its last day if it is shorter). */
  previousPeriod: Period;
  tiles: HomeTile[];
  visitsByDay: HomeChart;
  oosByWeek: HomeChart;
  attention: HomeAttention;
}

/** A stored standard report: its id and views. */
export interface HomeReport {
  id: string;
  views: unknown[];
  /** Required parameters not chosen yet. */
  missing: TemplateParam[];
}

/** The outcome of one run. */
export type HomeRun =
  | { ok: true; rows: (string | number | boolean | null)[][] }
  | { ok: false; state: Exclude<HomeState, "ok"> };

export interface HomeInput {
  today: string;
  /** Standard reports of the project by template key. */
  reports: Map<string, HomeReport>;
  run(def: ReportDefinition, screen: ScreenFilters, report: HomeReport): Promise<HomeRun>;
  /** The lists of «Needs attention» (Г13), already in the user's scope. */
  noSync: Extract<AttentionItem, { kind: "no_sync" }>[];
  overdueTasks: Extract<AttentionItem, { kind: "task_overdue" }>[];
}

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
const iso = (d: Date) => d.toISOString().slice(0, 10);

/** The current month up to `today` and the same days of the previous month (RFC-5). */
export function homePeriods(today: string): { period: Period; previousPeriod: Period } {
  const [y, m, d] = parts(today);
  const prevLast = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return {
    period: { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: today },
    previousPeriod: {
      from: iso(new Date(Date.UTC(y, m - 2, 1))),
      to: iso(new Date(Date.UTC(y, m - 2, Math.min(d, prevLast)))),
    },
  };
}

/** The last 7 days to `today` and the 7 before (the OOS rule of Г13). */
export function oosWeeks(today: string): { last: Period; previous: Period } {
  return {
    last: { from: addDays(today, -6), to: today },
    previous: { from: addDays(today, -13), to: addDays(today, -7) },
  };
}

const range = (p: Period): ReportRange => ({ from: p.from, to: p.to });

type Viewish = { metrics?: ReportMetric[]; filters?: ReportFilter; title?: string };

/** View `index` of a report as a definition; `undefined` — no such view. */
function viewOf(report: HomeReport | undefined, index: number): Viewish | undefined {
  const view = report?.views[index];
  return view !== null && typeof view === "object" ? (view as Viewish) : undefined;
}

/**
 * A KPI of one metric of a report's view, with the view's filters: the number the report shows
 * for the same period (the period of the screen replaces them).
 */
export function kpiOf(view: Viewish, metric: ReportMetric): ReportDefinition {
  return {
    schema_version: 1,
    title: typeof view.title === "string" ? view.title : "KPI",
    view: "kpi",
    metrics: [metric],
    ...(view.filters === undefined ? {} : { filters: view.filters }),
  } as ReportDefinition;
}

/** Which report and metric each tile shows (ADR-0073 п. 2). */
function tileSource(
  key: HomeTileKey,
  reports: Map<string, HomeReport>,
): { report: HomeReport; def: ReportDefinition } | undefined {
  const pick = (
    template: string,
    view: number,
    metric: (v: Viewish) => ReportMetric | undefined,
  ) => {
    const report = reports.get(template);
    const v = viewOf(report, view);
    const m = v === undefined ? undefined : metric(v);
    return report === undefined || v === undefined || m === undefined
      ? undefined
      : { report, def: kpiOf(v, m) };
  };
  const byField = (field: string) => (v: Viewish) => v.metrics?.find((m) => m.field === field);
  switch (key) {
    case "plan_completion":
      return pick("plan_completion", 1, byField("sys.plan_completion"));
    case "oos":
      return pick("availability", 2, (v) => v.metrics?.find((m) => m.agg === "share_false"));
    case "visits":
      return pick("team_activity", 0, byField("sys.visits"));
    case "photos":
      return pick("photos", 0, () => ({ field: "sys.photos" }));
  }
}

const firstNumber = (run: HomeRun): number | null => {
  if (!run.ok) return null;
  const v = run.rows[0]?.[0];
  return typeof v === "number" ? v : null;
};

async function tile(key: HomeTileKey, input: HomeInput, home: Periods): Promise<HomeTile> {
  const source = tileSource(key, input.reports);
  const reportId = input.reports.get(TILE_REPORT[key])?.id ?? null;
  if (source === undefined) return { key, reportId, value: null, previous: null, state: "ok" };
  if (source.report.missing.length > 0) {
    return { key, reportId, value: null, previous: null, state: "not_configured" };
  }
  const current = await input.run(source.def, { period: range(home.period) }, source.report);
  if (!current.ok) return { key, reportId, value: null, previous: null, state: current.state };
  const before = await input.run(source.def, { period: range(home.previousPeriod) }, source.report);
  return {
    key,
    reportId,
    value: firstNumber(current),
    previous: firstNumber(before),
    state: before.ok ? "ok" : before.state,
  };
}

/** The report a tile opens. */
export const TILE_REPORT: Record<HomeTileKey, string> = {
  plan_completion: "plan_completion",
  oos: "availability",
  visits: "team_activity",
  photos: "photos",
};

type Periods = { period: Period; previousPeriod: Period };

/** Visits by day of the last 30 days: the visits of «Team activity» by date. */
async function visitsByDay(input: HomeInput): Promise<HomeChart> {
  const report = input.reports.get("team_activity");
  const period = { from: addDays(input.today, -29), to: input.today };
  const view = viewOf(report, 0);
  const metric = view?.metrics?.find((m) => m.field === "sys.visits");
  if (report === undefined || metric === undefined) {
    return { reportId: report?.id ?? null, period, points: [], state: "ok" };
  }
  const def = {
    schema_version: 1,
    title: "Visits by day",
    view: "chart",
    chart: "bar",
    rows: [{ field: "sys.date", grain: "day" }],
    metrics: [metric],
    sort: [{ field: "sys.date", dir: "asc" }],
  } as ReportDefinition;
  const run = await input.run(def, { period: range(period) }, report);
  return chart(report.id, period, run, fillDays(period));
}

/** OOS by week: the chart of «Availability (OOS)» as stored (its own period). */
async function oosByWeek(input: HomeInput): Promise<HomeChart> {
  const report = input.reports.get("availability");
  const period = { from: addDays(input.today, -29), to: input.today };
  const view = viewOf(report, 1);
  if (report === undefined || view === undefined) {
    return { reportId: report?.id ?? null, period, points: [], state: "ok" };
  }
  if (report.missing.length > 0) {
    return { reportId: report.id, period, points: [], state: "not_configured" };
  }
  const run = await input.run(view as ReportDefinition, { period: range(period) }, report);
  return chart(report.id, period, run, undefined);
}

/** Every day of `period`: days without visits are bars of 0, not gaps. */
function fillDays(period: Period): string[] {
  const out: string[] = [];
  for (let d = period.from; d <= period.to; d = addDays(d, 1)) out.push(d);
  return out;
}

function chart(
  reportId: string,
  period: Period,
  run: HomeRun,
  days: string[] | undefined,
): HomeChart {
  if (!run.ok) return { reportId, period, points: [], state: run.state };
  const found = new Map<string, number | null>();
  for (const [date, value] of run.rows) {
    if (typeof date === "string") found.set(date, typeof value === "number" ? value : null);
  }
  const dates = days ?? [...found.keys()].sort();
  const points = dates.map((date) => ({ date, value: found.get(date) ?? (days ? 0 : null) }));
  return { reportId, period, points, state: "ok" };
}

/**
 * SKU whose OOS of the last 7 days grew by {@link OOS_GROWTH_PP} points or more against the 7 days
 * before, with at least {@link OOS_MIN_ANSWERS} answers in each (Г13): the metric of «Availability
 * (OOS)» by SKU for both weeks.
 */
type OosRows = { items: Extract<AttentionItem, { kind: "oos_growth" }>[]; state: HomeState };

async function oosGrowth(input: HomeInput): Promise<OosRows> {
  const report = input.reports.get("availability");
  const view = viewOf(report, 0);
  const share = view?.metrics?.find((m) => m.agg === "share_false");
  if (report === undefined || share === undefined) return { items: [], state: "ok" };
  if (report.missing.length > 0) return { items: [], state: "not_configured" };
  const def = {
    schema_version: 1,
    title: "OOS by SKU",
    view: "table",
    rows: ["sys.product"],
    metrics: [share, { field: share.field, agg: "count" }],
    limit: 1000,
  } as ReportDefinition;
  const weeks = oosWeeks(input.today);
  const last = await input.run(def, { period: range(weeks.last) }, report);
  if (!last.ok) return { items: [], state: last.state };
  const before = await input.run(def, { period: range(weeks.previous) }, report);
  if (!before.ok) return { items: [], state: before.state };
  const prev = new Map<string, { share: number; count: number }>();
  for (const [id, s, c] of before.rows) {
    if (typeof id === "string" && typeof s === "number" && typeof c === "number") {
      prev.set(id, { share: s, count: c });
    }
  }
  const out: Extract<AttentionItem, { kind: "oos_growth" }>[] = [];
  for (const [id, s, c] of last.rows) {
    if (typeof id !== "string" || typeof s !== "number" || typeof c !== "number") continue;
    const p = prev.get(id);
    if (p === undefined || c < OOS_MIN_ANSWERS || p.count < OOS_MIN_ANSWERS) continue;
    // Shares are float8 divisions: 60 − 50 may come out as 9.999…
    if (s - p.share >= OOS_GROWTH_PP - 1e-9) {
      out.push({ kind: "oos_growth", productId: id, name: "", share: s, previous: p.share });
    }
  }
  const items = out
    .sort((a, b) => b.share - b.previous - (a.share - a.previous))
    .slice(0, ATTENTION_LIMIT);
  return { items, state: "ok" };
}

/** The whole home page; the runs go one after another (heavy ones share the project's limit). */
export async function projectHome(
  input: HomeInput,
  productNames: (ids: string[]) => Promise<Map<string, string>>,
): Promise<ProjectHome> {
  const periods = homePeriods(input.today);
  const tiles: HomeTile[] = [];
  for (const key of HOME_TILES) tiles.push(await tile(key, input, periods));
  const byDay = await visitsByDay(input);
  const byWeek = await oosByWeek(input);
  const growth = await oosGrowth(input);
  const names = await productNames(growth.items.map((g) => g.productId));
  for (const g of growth.items) g.name = names.get(g.productId) ?? "";
  return {
    today: input.today,
    ...periods,
    tiles,
    visitsByDay: byDay,
    oosByWeek: byWeek,
    attention: {
      items: [...input.noSync, ...input.overdueTasks, ...growth.items],
      oosState: growth.state,
      oosReportId: input.reports.get("availability")?.id ?? null,
      oosPeriod: oosWeeks(input.today).last,
      activityReportId: input.reports.get("team_activity")?.id ?? null,
    },
  };
}

// --- Lists read from the marts (Г13) ----------------------------------------------------------

export interface AttentionScope {
  projectId: string;
  /** Today in the project's time zone. */
  today: string;
  now: Date;
  /** A supervisor's subtree; `undefined` — the whole project. */
  team: readonly string[] | undefined;
  /** The supervisor: tasks they set are theirs too (as in `tasks`). */
  userId: string;
  /** Correlated subquery: the last pull of the user in `userId` (`sync`). */
  lastPullAt(userId: SQL): SQL;
}

/**
 * Active field workers and supervisors with a planned visit today or yesterday whose last sync is
 * older than {@link NO_SYNC_HOURS} hours, or who never synchronised; the oldest first.
 */
export async function staffWithoutSync(
  tx: Transaction,
  scope: AttentionScope,
): Promise<Extract<AttentionItem, { kind: "no_sync" }>[]> {
  if (scope.team !== undefined && scope.team.length === 0) return [];
  const lastPull = scope.lastPullAt(sql`${dimUser.userId}`);
  const since = new Date(scope.now.getTime() - NO_SYNC_HOURS * 3_600_000).toISOString();
  const planned = sql`EXISTS (SELECT 1 FROM ${factPlan} WHERE ${factPlan.projectId} = ${dimUser.projectId} AND ${factPlan.userId} = ${dimUser.userId} AND ${factPlan.planDate} BETWEEN ${addDays(scope.today, -1)}::date AND ${scope.today}::date)`;
  const rows = await tx
    .select({
      userId: dimUser.userId,
      name: dimUser.name,
      lastSyncAt: sql<Date | null>`${lastPull}`.mapWith(dimUser.deactivatedAt),
    })
    .from(dimUser)
    .where(
      and(
        eq(dimUser.projectId, scope.projectId),
        eq(dimUser.isMember, true),
        isNull(dimUser.deactivatedAt),
        inArray(dimUser.role, [...MOBILE_ROLES]),
        scope.team === undefined ? undefined : inArray(dimUser.userId, [...scope.team]),
        planned,
        sql`(${lastPull} IS NULL OR ${lastPull} < ${since}::timestamptz)`,
      ),
    )
    .orderBy(sql`${lastPull} ASC NULLS FIRST`, asc(dimUser.name))
    .limit(ATTENTION_LIMIT);
  return rows.map((r) => ({
    kind: "no_sync",
    userId: r.userId,
    name: r.name,
    lastSyncAt: r.lastSyncAt?.toISOString() ?? null,
  }));
}

/**
 * Open tasks past their due date (as `sys.tasks_overdue`); a supervisor's — of their team or set by
 * them. The longest overdue first.
 */
export async function overdueTasks(
  tx: Transaction,
  scope: AttentionScope,
): Promise<Extract<AttentionItem, { kind: "task_overdue" }>[]> {
  const team = scope.team;
  const rows = await tx
    .select({
      taskId: factTask.taskId,
      assigneeId: factTask.assigneeId,
      assigneeName: dimUser.name,
      outletId: factTask.outletId,
      outletName: dimOutlet.name,
      dueDate: factTask.dueDate,
    })
    .from(factTask)
    .leftJoin(
      dimUser,
      and(eq(dimUser.projectId, factTask.projectId), eq(dimUser.userId, factTask.assigneeId)),
    )
    .leftJoin(
      dimOutlet,
      and(eq(dimOutlet.projectId, factTask.projectId), eq(dimOutlet.outletId, factTask.outletId)),
    )
    .where(
      and(
        eq(factTask.projectId, scope.projectId),
        eq(factTask.status, "open"),
        sql`${factTask.dueDate} < ${scope.today}::date`,
        team === undefined
          ? undefined
          : or(
              eq(factTask.authorId, scope.userId),
              team.length === 0 ? sql`FALSE` : inArray(factTask.assigneeId, [...team]),
            ),
      ),
    )
    .orderBy(asc(factTask.dueDate), asc(factTask.taskId))
    .limit(ATTENTION_LIMIT);
  return rows.map((r) => ({
    kind: "task_overdue",
    taskId: r.taskId,
    assigneeId: r.assigneeId,
    assigneeName: r.assigneeName ?? "",
    outletId: r.outletId,
    outletName: r.outletName ?? "",
    dueDate: r.dueDate,
  }));
}

/** Names of SKU from the mart. */
export async function productNames(
  tx: Transaction,
  projectId: string,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx
    .select({ id: dimProduct.productId, name: dimProduct.name })
    .from(dimProduct)
    .where(and(eq(dimProduct.projectId, projectId), inArray(dimProduct.productId, [...ids])));
  return new Map(rows.map((r) => [r.id, r.name]));
}
