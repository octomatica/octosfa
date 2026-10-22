// The home page of a project (task 5.10, RFC-5 «Главная страница проекта», ADR-0073): tiles with
// their change against the previous month, chart series, rows of «Needs attention» and where each
// of them leads, the section tiles of the role.
import type { components } from "@sfa/api-client";
import {
  canManagePlan,
  canPublishConfig,
  canViewReports,
  canViewTeamWork,
  canViewVisits,
} from "./access";
import type { ChartData, ReportColumn, ReportSearch } from "./reports";
import { dimensionText } from "./reports";
import type { SessionUser } from "./session";
import { dateText } from "./visit-format";

type Schemas = components["schemas"];
export type ProjectHome = Schemas["ProjectHome"];
export type HomeTile = Schemas["HomeTile"];
export type HomeChart = Schemas["HomeChart"];
export type AttentionItem = Schemas["AttentionItem"];

/** «Needs attention» shows this many rows before «Show all» (В5). */
export const ATTENTION_ROWS = 10;

export const TILE_LABELS: Record<HomeTile["key"], string> = {
  plan_completion: "Plan completion",
  oos: "OOS",
  visits: "Visits",
  photos: "Photos",
};

/** Percent tiles change in percentage points, counters — in percent. */
const PERCENT_TILES: readonly HomeTile["key"][] = ["plan_completion", "oos"];

const number = (n: number, digits: number) =>
  n.toLocaleString("en-GB", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

/** The value of a tile as people read it; nothing — `—`. */
export function tileValue(tile: HomeTile): string {
  if (tile.value === null) return "—";
  return PERCENT_TILES.includes(tile.key) ? `${number(tile.value, 1)}%` : number(tile.value, 0);
}

export interface TileChange {
  /** `up`, `down` or `same`. */
  direction: "up" | "down" | "same";
  /** «+3.5 pp», «−20%». */
  text: string;
}

/**
 * The change of a tile against the same days of the previous month; `undefined` — nothing to
 * compare (no value, or a counter that was 0).
 */
export function tileChange(tile: HomeTile): TileChange | undefined {
  if (tile.value === null || tile.previous === null) return undefined;
  const percent = PERCENT_TILES.includes(tile.key);
  if (!percent && tile.previous === 0) return undefined;
  const delta = percent
    ? tile.value - tile.previous
    : ((tile.value - tile.previous) / tile.previous) * 100;
  const rounded = Math.round(delta * 10) / 10;
  const direction = rounded > 0 ? "up" : rounded < 0 ? "down" : "same";
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return { direction, text: `${sign}${number(Math.abs(rounded), 1)}${percent ? " pp" : "%"}` };
}

/** «1–15 Sep» style period of a comparison. */
export function periodText(period: { from: string; to: string }): string {
  const from = dateText(period.from) ?? period.from;
  const to = dateText(period.to) ?? period.to;
  return from === to ? from : `${from} – ${to}`;
}

const metricColumn = (type: "integer" | "percent", label: string): ReportColumn => ({
  field: label,
  kind: "metric",
  label,
  type,
  grain: null,
  agg: null,
  currency: null,
  options: null,
  hidden: false,
});

/** A chart of the home page as the series of the report chart. */
export function homeChartData(
  chart: HomeChart,
  grain: "day" | "week",
  metric: { type: "integer" | "percent"; label: string },
): ChartData {
  const date = { type: "date", grain, options: null } as const;
  return {
    categories: chart.points.map((p) => dimensionText(date, p.date, {})),
    series: [{ name: metric.label, data: chart.points.map((p) => p.value) }],
    metric: metricColumn(metric.type, metric.label),
  };
}

/** Where a row of «Needs attention» leads (ADR-0073 п. 4). */
export type AttentionLink =
  | { to: "/projects/$projectId/reports/$reportId"; reportId: string; search: ReportSearch }
  | { to: "/projects/$projectId/tasks/$taskId"; taskId: string };

export function attentionLink(
  item: AttentionItem,
  home: Pick<ProjectHome, "attention">,
): AttentionLink | undefined {
  const a = home.attention;
  switch (item.kind) {
    case "no_sync":
      return a.activity_report_id === null
        ? undefined
        : {
            to: "/projects/$projectId/reports/$reportId",
            reportId: a.activity_report_id,
            search: { period: "today", user: item.user_id },
          };
    case "task_overdue":
      return { to: "/projects/$projectId/tasks/$taskId", taskId: item.task_id };
    case "oos_growth":
      return a.oos_report_id === null
        ? undefined
        : {
            to: "/projects/$projectId/reports/$reportId",
            reportId: a.oos_report_id,
            search: {
              period: "custom",
              from: a.oos_period.from,
              to: a.oos_period.to,
              product: item.product_id,
            },
          };
  }
}

/** How long ago: «30 h», «3 days». */
function since(at: string, now: number): string {
  const hours = Math.max(0, Math.floor((now - new Date(at).getTime()) / 3_600_000));
  return hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`;
}

/** The text of a row: what is wrong and with whom. */
export function attentionText(item: AttentionItem, now: number): { title: string; detail: string } {
  switch (item.kind) {
    case "no_sync":
      return {
        title: item.name,
        detail:
          item.last_sync_at === null
            ? "Never synced"
            : `No sync for ${since(item.last_sync_at, now)}`,
      };
    case "task_overdue":
      return {
        title: `Task overdue since ${dateText(item.due_date) ?? item.due_date}`,
        detail: `${item.assignee_name} · ${item.outlet_name}`,
      };
    case "oos_growth":
      return {
        title: `OOS up: ${item.name}`,
        detail: `${number(item.previous, 1)}% → ${number(item.share, 1)}% in the last 7 days`,
      };
  }
}

export interface SectionTile {
  label: string;
  to:
    | "/projects/$projectId/outlets"
    | "/projects/$projectId/visits"
    | "/projects/$projectId/reports"
    | "/projects/$projectId/tasks"
    | "/projects/$projectId/builder";
  description: string;
}

/** Sections of the project the user may open (RFC-5: outlets, visits, reports, tasks, builder). */
export function sectionTiles(user: SessionUser, projectId: string): SectionTile[] {
  const out: SectionTile[] = [];
  if (canManagePlan(user, projectId))
    out.push({
      label: "Outlets",
      to: "/projects/$projectId/outlets",
      description: "Import, edit, assign staff",
    });
  if (canViewVisits(user, projectId))
    out.push({
      label: "Visits",
      to: "/projects/$projectId/visits",
      description: "Visits with answers and photos",
    });
  if (canViewReports(user, projectId))
    out.push({
      label: "Reports",
      to: "/projects/$projectId/reports",
      description: "Standard reports of the project",
    });
  if (canViewTeamWork(user, projectId))
    out.push({
      label: "Tasks",
      to: "/projects/$projectId/tasks",
      description: "Tasks for outlets and their results",
    });
  if (canPublishConfig(user, projectId))
    out.push({
      label: "Visit builder",
      to: "/projects/$projectId/builder",
      description: "Blocks and questions of the visit",
    });
  return out;
}
