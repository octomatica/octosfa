// Demo points of the location log on staging (task L.7, ADR-0124): the phones of the demo field
// workers send the points their app would have measured during the demo visits (seed-demo-visits)
// — «Карта дня» in the morning, the start, two photos and the finish of every completed visit — so
// that «Карта дня» of the admin has days to show before anyone works with the log on. The points go
// through the mobile route as from a phone: the switch, the skipped points and the repeats are the
// server's.
//
// Every id is derived from the seed and the visit, so a rerun sends the same points and the server
// answers «duplicates». The tool turns nothing on: the log stays the Project admin's switch.
import type { App } from "./app.ts";
import { SURFACES } from "./app.ts";
import { addDays, localDate, random, stableUuid } from "./demo-visits.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const APP_VERSION = "99.0.0";
/** Points in one request, as the phone sends them (ADR-0124 п. 6). */
const BATCH = 500;

export interface DemoLocationDeps {
  app: App;
  /** An access token of the account by email. */
  token(email: string, app: "admin" | "mobile"): Promise<string>;
  now(): Date;
  log(line: string): void;
}

export interface DemoLocationOptions {
  projectId: string;
  /** The Project admin whose rights read the switch, the staff and their visits. */
  adminEmail: string;
  /** Field workers whose phones send points; unset — every active field worker with visits. */
  workerEmails?: readonly string[] | undefined;
  /** Days back from today whose visits get points. */
  days: number;
  seed: string;
}

export interface DemoLocationSummary {
  /** Field workers with completed visits in the days. */
  workers: number;
  visits: number;
  /** Points sent; a rerun sends them again and the server counts them as duplicates. */
  points: number;
  accepted: number;
  duplicates: number;
  skipped: number;
  /** First and last day with points; `null` — no completed visits in the window. */
  first_day: string | null;
  last_day: string | null;
}

/** The log is off in the project, or a named field worker is not in it. */
export class DemoLocationError extends Error {}

interface Person {
  id: string;
  email: string;
  role: string;
  deactivated_at: string | null;
}

interface Place {
  latitude: number;
  longitude: number;
  accuracy_m: number | null;
}

interface Visit {
  id: string;
  local_date: string;
  started_at: string;
  finished_at: string | null;
  start: Place | null;
  finish: Place | null;
}

interface Point {
  id: string;
  source: "visit_start" | "visit_finish" | "photo" | "day_map";
  lat: number;
  lon: number;
  accuracy_m: number;
  measured_at: string;
  visit_id: string | null;
}

const METRES_PER_DEGREE = 111_320;

/** `metres` away from the place in a direction of `rnd`. */
function near(rnd: () => number, at: Place, metres: number): { lat: number; lon: number } {
  const angle = rnd() * 2 * Math.PI;
  const d = metres * (0.5 + rnd() / 2);
  return {
    lat: at.latitude + (d * Math.cos(angle)) / METRES_PER_DEGREE,
    lon:
      at.longitude +
      (d * Math.sin(angle)) / (METRES_PER_DEGREE * Math.cos((at.latitude * Math.PI) / 180)),
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * The points of one field worker's visits: per day «Карта дня» 10–25 minutes before the first visit,
 * a few hundred metres from it; per visit the start, two photos near it and the finish.
 */
export function visitPoints(seed: string, userId: string, visits: readonly Visit[]): Point[] {
  const points: Point[] = [];
  const days = new Map<string, Visit[]>();
  for (const v of visits) {
    if (!v.start || !v.finished_at) continue;
    days.set(v.local_date, [...(days.get(v.local_date) ?? []), v]);
  }
  for (const [date, list] of [...days].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a.started_at.localeCompare(b.started_at));
    const first = list[0] as Visit;
    const rnd = random(`${seed}:location:${userId}:${date}`);
    const opened = new Date(Date.parse(first.started_at) - (10 + rnd() * 15) * 60_000);
    points.push({
      id: stableUuid(`${seed}:location:${userId}:${date}:day_map`),
      source: "day_map",
      ...near(rnd, first.start as Place, 400),
      accuracy_m: round(15 + rnd() * 30),
      measured_at: opened.toISOString(),
      visit_id: null,
    });
    for (const v of list) {
      const start = v.start as Place;
      const key = (what: string) => stableUuid(`${seed}:location:${v.id}:${what}`);
      const from = Date.parse(v.started_at);
      const to = Date.parse(v.finished_at as string);
      points.push({
        id: key("visit_start"),
        source: "visit_start",
        lat: start.latitude,
        lon: start.longitude,
        accuracy_m: start.accuracy_m ?? round(5 + rnd() * 15),
        measured_at: v.started_at,
        visit_id: v.id,
      });
      for (const [n, share] of [0.3, 0.7].entries()) {
        points.push({
          id: key(`photo:${n}`),
          source: "photo",
          ...near(rnd, start, 15),
          accuracy_m: round(5 + rnd() * 15),
          measured_at: new Date(from + (to - from) * share).toISOString(),
          visit_id: v.id,
        });
      }
      // Seeded visits finish without coordinates: a few metres from the start.
      const finish = v.finish
        ? { lat: v.finish.latitude, lon: v.finish.longitude }
        : near(rnd, start, 10);
      points.push({
        id: key("visit_finish"),
        source: "visit_finish",
        ...finish,
        accuracy_m: v.finish?.accuracy_m ?? round(5 + rnd() * 15),
        measured_at: v.finished_at as string,
        visit_id: v.id,
      });
    }
  }
  return points;
}

/**
 * Local dates whose visits get points: `days` back from yesterday, never today (the phone sends
 * today's own points), never older than the term of the project less a day of time zones; at least yesterday.
 */
export function demoWindow(
  today: string,
  days: number,
  retentionDays: number,
): { from: string; to: string } {
  const back = Math.max(1, Math.min(days, retentionDays - 1));
  return { from: addDays(today, -back), to: addDays(today, -1) };
}

export async function seedDemoLocation(
  deps: DemoLocationDeps,
  options: DemoLocationOptions,
): Promise<DemoLocationSummary> {
  const { app } = deps;
  const { projectId, seed } = options;

  async function call<T>(
    token: string,
    surface: "admin" | "mobile",
    method: "GET" | "POST",
    path: string,
    payload?: object,
  ): Promise<T> {
    const res = await app.inject({
      method,
      url: `${surface === "admin" ? ADMIN : MOBILE}${path}`,
      headers: {
        authorization: `Bearer ${token}`,
        "x-app-version": APP_VERSION,
        "x-device-time": deps.now().toISOString(),
      },
      ...(payload === undefined ? {} : { payload }),
    });
    if (res.statusCode >= 300) {
      throw new Error(`${method} ${path}: ${res.statusCode} ${res.body}`);
    }
    return res.json() as T;
  }

  const base = `/projects/${projectId}`;
  const office = await deps.token(options.adminEmail, "admin");
  const settings = await call<{ enabled: boolean; retention_days: number }>(
    office,
    "admin",
    "GET",
    `${base}/location-settings`,
  );
  if (!settings.enabled) {
    throw new DemoLocationError(
      "the location log is off in this project: the Project admin turns it on in Settings → Location log",
    );
  }
  const people = await call<Person[]>(office, "admin", "GET", `${base}/users?status=active`);
  const active = people.filter((p) => p.role === "field_worker" && p.deactivated_at === null);
  const wanted = options.workerEmails?.map((e) => e.toLowerCase());
  const workers = wanted ? active.filter((p) => wanted.includes(p.email.toLowerCase())) : active;
  const missing = wanted?.filter((e) => !workers.some((w) => w.email.toLowerCase() === e));
  if (missing && missing.length > 0) {
    throw new DemoLocationError(
      `not an active field worker of this project: ${missing.join(", ")}`,
    );
  }

  const { from, to } = demoWindow(
    localDate(deps.now(), "UTC"),
    options.days,
    settings.retention_days,
  );
  const summary: DemoLocationSummary = {
    workers: 0,
    visits: 0,
    points: 0,
    accepted: 0,
    duplicates: 0,
    skipped: 0,
    first_day: null,
    last_day: null,
  };
  for (const worker of workers) {
    const visits: Visit[] = [];
    let cursor: string | null = null;
    do {
      const query = new URLSearchParams({
        user_id: worker.id,
        status: "completed",
        from,
        to,
        limit: "200",
        ...(cursor ? { cursor } : {}),
      });
      const page: { visits: Visit[]; next_cursor: string | null } = await call(
        office,
        "admin",
        "GET",
        `${base}/visits?${query}`,
      );
      visits.push(...page.visits);
      cursor = page.next_cursor;
    } while (cursor);
    const points = visitPoints(seed, worker.id, visits);
    if (points.length === 0) continue;
    summary.workers += 1;
    summary.visits += new Set(points.map((p) => p.visit_id).filter(Boolean)).size;
    const phone = await deps.token(worker.email, "mobile");
    for (let i = 0; i < points.length; i += BATCH) {
      const batch = points.slice(i, i + BATCH);
      const answer = await call<{ accepted: number; duplicates: number; skipped: number }>(
        phone,
        "mobile",
        "POST",
        `${base}/location-points`,
        { points: batch },
      );
      summary.points += batch.length;
      summary.accepted += answer.accepted;
      summary.duplicates += answer.duplicates;
      summary.skipped += answer.skipped;
    }
    const dates = visits.map((v) => v.local_date).sort();
    const first = dates[0] as string;
    const last = dates[dates.length - 1] as string;
    if (summary.first_day === null || first < summary.first_day) summary.first_day = first;
    if (summary.last_day === null || last > summary.last_day) summary.last_day = last;
    deps.log(`${worker.email}: ${points.length} points of ${first}…${last}`);
  }
  return summary;
}
