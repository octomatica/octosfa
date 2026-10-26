// «Day map» of the admin (task L.6, ADR-0124 п. 12, RFC-5 «Карта дня»): points of the location log of
// a staff member on a day of the project, as rows of the list and marks of the map. No lines between
// them: a point is where the app measured anyway, not a track.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { ApiError } from "./errors";
import { localTime } from "./visit-format";

export type LocationDay = components["schemas"]["LocationDay"];
export type LocationPoint = components["schemas"]["LocationPoint"];
type VisitSummary = components["schemas"]["VisitSummary"];

/** How a mark looks: the four sources of ADR-0124 п. 2 (a task photo is a photo); other — unknown. */
export type PointKind = "start" | "finish" | "photo" | "map" | "other";

const KINDS: Readonly<Record<string, PointKind>> = {
  visit_start: "start",
  visit_finish: "finish",
  photo: "photo",
  task_photo: "photo",
  day_map: "map",
};

export const pointKind = (source: string): PointKind => KINDS[source] ?? "other";

/** The legend: one entry per look of a mark, in the order of a visit. */
export const LEGEND: readonly Exclude<PointKind, "other">[] = ["start", "finish", "photo", "map"];

/** «Visit start», «Task photo»…; a source the admin does not know yet — as the server sent it. */
export function sourceText(source: string): string {
  const s = t().dayMap.sources;
  return source in s ? s[source as keyof typeof s] : source;
}

/** Worse than this, a point is flagged «low accuracy»: it may be a block away from the person. */
export const LOW_ACCURACY_M = 100;

/** A point as the list and the map show it: numbered from 1 by the time of measurement. */
export interface PointRow {
  id: string;
  n: number;
  kind: PointKind;
  lat: number;
  lon: number;
  /** Metres, rounded. */
  accuracy: number;
  low: boolean;
  /** `09:03` in the time zone of the project. */
  time: string;
  source: string;
  /** The outlet of the visit, when the visit has reached the server. */
  place?: string;
  /** Set when the visit is known: the row links to it. */
  visitId?: string;
}

const outletText = (o: VisitSummary["outlet"]) => (o.address ? `${o.name} · ${o.address}` : o.name);

/** Rows of a day; `visits` — visits of the person around the day, to name the outlet of a point. */
export function pointRows(day: LocationDay, visits: readonly VisitSummary[]): PointRow[] {
  const byId = new Map(visits.map((v) => [v.id, v]));
  return day.points.map((p, i) => {
    const visit = p.visit_id ? byId.get(p.visit_id) : undefined;
    return {
      id: p.id,
      n: i + 1,
      kind: pointKind(p.source),
      lat: p.lat,
      lon: p.lon,
      accuracy: Math.round(p.accuracy_m),
      low: p.accuracy_m > LOW_ACCURACY_M,
      time: localTime(p.measured_at, day.timezone),
      source: sourceText(p.source),
      ...(visit ? { place: outletText(visit.outlet), visitId: visit.id } : {}),
    };
  });
}

/** «8 points · 08:12–16:30»; no points — «No points». */
export function daySummary(rows: readonly PointRow[]): string {
  const m = t().dayMap;
  const first = rows[0];
  const last = rows.at(-1);
  if (!first || !last) return m.noPoints;
  return first === last
    ? `${m.points(rows.length)} · ${first.time}`
    : `${m.points(rows.length)} · ${first.time}–${last.time}`;
}

/** Today in `timeZone`, `YYYY-MM-DD`: the day the screen opens on. */
export function todayIn(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** «Fri, 24 Oct 2026» — the chosen day next to its field. */
export function dayText(date: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(`${date}T00:00:00Z`));
}

/** The log is off in the project (403 `location_log_disabled`, В6): the screen says so. */
export function logDisabled(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 403 &&
    (err.body as { code?: unknown } | undefined)?.code === "location_log_disabled"
  );
}

/** A `YYYY-MM-DD` the API takes; anything else in the address is dropped. */
export const isDay = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
