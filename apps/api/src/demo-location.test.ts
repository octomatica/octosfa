// Demo points of the location log (task L.7, ADR-0124) against a migrated Postgres: the tool refuses
// while the log is off, then sends «Карта дня», start, photos and finish of every completed visit of
// the field workers; «Карта дня» of the admin shows them by time; a rerun adds nothing.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { mobileToken, seedVisits, VISIT } from "../test/visits-fixture.ts";
import { SURFACES } from "./app.ts";
import {
  type DemoLocationDeps,
  DemoLocationError,
  demoWindow,
  seedDemoLocation,
  visitPoints,
} from "./demo-location.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
/** Two days after the seeded visits of the field worker (2026-10-15 and 16, 09:00–09:20 UTC). */
const NOW = new Date("2026-10-17T12:00:00Z");
const OPTIONS = { projectId: P, adminEmail: USERS.projectAdmin.email, days: 14, seed: "test" };

let h: Harness;
let deps: DemoLocationDeps;
let pa = "";

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, { seed: seedVisits, start: NOW });
  pa = await adminToken(USERS.projectAdmin.email);
  deps = {
    app: h.app,
    token: (email, surface) => (surface === "admin" ? adminToken(email) : mobileToken(h, email)),
    now: () => NOW,
    log: () => {},
  };
}, 180_000);

afterAll(async () => {
  await h?.close();
});

describe("demo location points", () => {
  test("refuse while the log is off: the switch stays the Project admin's", async () => {
    await expect(seedDemoLocation(deps, OPTIONS)).rejects.toBeInstanceOf(DemoLocationError);
  });

  test("a named email must be an active field worker of the project", async () => {
    const on = await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/location-settings`,
      headers: { authorization: `Bearer ${pa}` },
      payload: { enabled: true },
    });
    expect(on.statusCode).toBe(200);
    await expect(
      seedDemoLocation(deps, { ...OPTIONS, workerEmails: [USERS.supervisor.email] }),
    ).rejects.toThrow(/not an active field worker of this project/);
  });

  test("points of every completed visit, shown by time; a rerun adds nothing", async () => {
    const first = await seedDemoLocation(deps, OPTIONS);
    // One field worker with visits on two days: per day the map, the start, two photos, the finish.
    expect(first).toEqual({
      workers: 1,
      visits: 2,
      points: 10,
      accepted: 10,
      duplicates: 0,
      skipped: 0,
      first_day: "2026-10-15",
      last_day: "2026-10-16",
    });
    const res = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${P}/location-points?user_id=${USERS.fieldWorker.id}&date=2026-10-15`,
      headers: { authorization: `Bearer ${pa}` },
    });
    expect(res.statusCode).toBe(200);
    const day = res.json() as {
      points: { source: string; visit_id: string | null; measured_at: string }[];
    };
    expect(day.points.map((p) => p.source)).toEqual([
      "day_map",
      "visit_start",
      "photo",
      "photo",
      "visit_finish",
    ]);
    expect(day.points.map((p) => p.visit_id)).toEqual([
      null,
      VISIT.worker,
      VISIT.worker,
      VISIT.worker,
      VISIT.worker,
    ]);
    expect(day.points[1]?.measured_at).toBe("2026-10-15T09:00:00.000Z");
    expect(day.points[4]?.measured_at).toBe("2026-10-15T09:20:00.000Z");

    const again = await seedDemoLocation(deps, {
      ...OPTIONS,
      workerEmails: [USERS.fieldWorker.email],
    });
    expect(again).toMatchObject({ points: 10, accepted: 0, duplicates: 10 });
  });

  test("the window ends yesterday: one day back sends only yesterday's visit", async () => {
    const yesterday = await seedDemoLocation(deps, { ...OPTIONS, days: 1 });
    expect(yesterday).toMatchObject({
      points: 5,
      duplicates: 5,
      first_day: "2026-10-16",
      last_day: "2026-10-16",
    });
  });
});

describe("demo window", () => {
  test("from days back to yesterday, within the term less a day, at least yesterday", () => {
    expect(demoWindow("2026-10-17", 14, 90)).toEqual({ from: "2026-10-03", to: "2026-10-16" });
    expect(demoWindow("2026-10-17", 14, 7)).toEqual({ from: "2026-10-11", to: "2026-10-16" });
    expect(demoWindow("2026-10-17", 0, 90)).toEqual({ from: "2026-10-16", to: "2026-10-16" });
  });
});

describe("visit points", () => {
  const place = { latitude: 54.5, longitude: 18.5, accuracy_m: null };
  const visit = (id: string, start: string, finish: string | null, date = "2026-10-15") => ({
    id,
    local_date: date,
    started_at: start,
    finished_at: finish,
    start: place,
    finish: { latitude: 54.5001, longitude: 18.5001, accuracy_m: 7 },
  });

  test("one map point per day, before its first visit; unfinished visits are left out", () => {
    const points = visitPoints("s", "u", [
      visit("1e000000-0000-4000-8000-000000000002", "2026-10-15T11:00:00Z", "2026-10-15T11:30:00Z"),
      visit("1e000000-0000-4000-8000-000000000001", "2026-10-15T09:00:00Z", "2026-10-15T09:30:00Z"),
      visit("1e000000-0000-4000-8000-000000000003", "2026-10-15T13:00:00Z", null),
    ]);
    expect(points.filter((p) => p.source === "day_map")).toHaveLength(1);
    expect(points).toHaveLength(9);
    const times = points.map((p) => Date.parse(p.measured_at));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeLessThan(Date.parse("2026-10-15T08:50:00Z"));
    const finish = points.find((p) => p.source === "visit_finish");
    expect(finish).toMatchObject({ lat: 54.5001, lon: 18.5001, accuracy_m: 7 });
    // Every point stays within a kilometre of the outlet.
    for (const p of points) {
      expect(Math.abs(p.lat - 54.5)).toBeLessThan(0.01);
      expect(Math.abs(p.lon - 18.5)).toBeLessThan(0.02);
    }
    // The same seed gives the same ids.
    expect(
      visitPoints("s", "u", [
        visit(
          "1e000000-0000-4000-8000-000000000001",
          "2026-10-15T09:00:00Z",
          "2026-10-15T09:30:00Z",
        ),
      ])[1]?.id,
    ).toBe(points[1]?.id);
  });
});
