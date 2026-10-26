// Task L.3 (ADR-0124 п. 6, 7, 9, 12): the batch of the location log from the phone, «Карта дня» and
// the settings «Журнал координат» against a migrated Postgres — repeats, skipped points, the log
// turned off (G-5), the skew of the device clock (G-4), the day of the project's time zone and the
// rights of every role (G-6).
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;
/** A field worker of project A outside the supervisor's team. */
const OTHER = USERS.noPassword.id;
/** API clock of the harness: 10:00 in Warsaw, the day of the project is 2026-10-15. */
const NOW = new Date("2026-10-15T08:00:00Z");
/** The phone is 20 minutes behind (G-4). */
const DEVICE_TIME = "2026-10-15T09:40:00+02:00";
const SKEW_MS = -20 * 60_000;

const id = (n: number) => `1f000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const VISIT = "1e000000-0000-4000-8000-000000000001";

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  await query(db.ownerUrl, "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
    S,
    W,
  ]);
}

let h: Harness;
const tokens = {
  platformAdmin: "",
  projectAdmin: "",
  observer: "",
  supervisor: "",
  worker: "",
  workerB: "",
};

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
  h = await harness(undefined, { seed, start: NOW });
  tokens.platformAdmin = await adminToken(USERS.platformAdmin.email);
  tokens.projectAdmin = await adminToken(USERS.projectAdmin.email);
  tokens.observer = await adminToken(USERS.observer.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
});

afterAll(async () => {
  await h?.close();
});

interface Point {
  id: string;
  source: string;
  lat: number;
  lon: number;
  accuracy_m: number;
  measured_at: string;
  visit_id?: string | null;
}

const point = (n: number, over: Partial<Point> = {}): Point => ({
  id: id(n),
  source: "day_map",
  lat: 52.2297,
  lon: 21.0122,
  accuracy_m: 14.5,
  measured_at: "2026-10-15T09:10:00+02:00",
  ...over,
});

function send(
  points: unknown[],
  o: { token?: string; project?: string; deviceTime?: string | null } = {},
) {
  const deviceTime = o.deviceTime === undefined ? DEVICE_TIME : o.deviceTime;
  return h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${o.project ?? P}/location-points`,
    headers: {
      authorization: `Bearer ${o.token ?? tokens.worker}`,
      ...(deviceTime === null ? {} : { "x-device-time": deviceTime }),
    },
    payload: { points },
  });
}

function settings(token: string, change?: object, project = P) {
  return h.app.inject({
    method: change ? "PATCH" : "GET",
    url: `${ADMIN}/projects/${project}/location-settings`,
    headers: { authorization: `Bearer ${token}` },
    ...(change ? { payload: change } : {}),
  });
}

function day(token: string, userId: string, date = "2026-10-15", project = P) {
  return h.app.inject({
    method: "GET",
    url: `${ADMIN}/projects/${project}/location-points`,
    headers: { authorization: `Bearer ${token}` },
    query: { user_id: userId, date },
  });
}

const stored = () =>
  query<{
    id: string;
    tenant_id: string;
    project_id: string;
    user_id: string;
    measured_at: Date;
    clock_skew_ms: string;
    visit_id: string | null;
  }>(
    h.db.ownerUrl,
    `SELECT id, tenant_id, project_id, user_id, measured_at, clock_skew_ms, visit_id
       FROM location_point ORDER BY id`,
  );

const setEnabled = async (on: boolean) =>
  expect((await settings(tokens.projectAdmin, { enabled: on })).statusCode).toBe(200);

describe("settings «Журнал координат»", () => {
  test("off with 90 days in a new project; the Project admin changes them", async () => {
    const res = await settings(tokens.projectAdmin);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: false, retention_days: 90 });
    const term = await settings(tokens.projectAdmin, { retention_days: 30 });
    expect(term.json()).toEqual({ enabled: false, retention_days: 30 });
    const empty = await settings(tokens.projectAdmin, {});
    expect(empty.json()).toEqual({ enabled: false, retention_days: 30 });
    expect((await settings(tokens.platformAdmin, { retention_days: 90 })).json()).toEqual({
      enabled: false,
      retention_days: 90,
    });
  });

  test("the term is 7–365 days; an unknown field is refused", async () => {
    for (const change of [{ retention_days: 6 }, { retention_days: 366 }, { track: true }]) {
      const res = await settings(tokens.projectAdmin, change);
      expect(res.statusCode, JSON.stringify(change)).toBe(400);
    }
    expect((await settings(tokens.projectAdmin)).json().retention_days).toBe(90);
  });

  test("the supervisor and the observer get 403, another client's project 404", async () => {
    for (const token of [tokens.supervisor, tokens.observer]) {
      expect((await settings(token)).statusCode).toBe(403);
      expect((await settings(token, { enabled: true })).statusCode).toBe(403);
    }
    expect((await settings(tokens.projectAdmin, undefined, B.project)).statusCode).toBe(404);
  });
});

describe("POST /projects/{projectId}/location-points", () => {
  test("the log off: 200 with every point skipped, nothing stored (G-5)", async () => {
    const res = await send([point(1), point(2)]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ accepted: 0, duplicates: 0, skipped: 2 });
    expect(await stored()).toEqual([]);
  });

  test("the switch reaches the phone in the pull and on the project", async () => {
    const pull = async () =>
      (
        await h.app.inject({
          method: "POST",
          url: `${MOBILE}/projects/${P}/sync/pull`,
          headers: { authorization: `Bearer ${tokens.worker}` },
          payload: { streams: {} },
        })
      ).json().settings.location_log_enabled;
    const project = async () =>
      (
        await h.app.inject({
          method: "GET",
          url: `${ADMIN}/projects/${P}`,
          headers: { authorization: `Bearer ${tokens.supervisor}` },
        })
      ).json().location_log_enabled;
    expect(await pull()).toBe(false);
    expect(await project()).toBe(false);
    await setEnabled(true);
    expect(await pull()).toBe(true);
    expect(await project()).toBe(true);
  });

  test("stores the points of the token's user, corrected by the skew (G-4)", async () => {
    const res = await send([
      point(10, { source: "visit_start", visit_id: VISIT }),
      point(11, { measured_at: "2026-10-15T07:30:00Z", lat: -90, lon: 180, accuracy_m: 0 }),
    ]);
    expect(res.json()).toEqual({ accepted: 2, duplicates: 0, skipped: 0 });
    const rows = await stored();
    expect(rows).toEqual([
      {
        id: id(10),
        tenant_id: IDS.tenant,
        project_id: P,
        user_id: W,
        // 09:10 on a phone 20 minutes behind is 09:30 in Warsaw.
        measured_at: new Date("2026-10-15T07:30:00Z"),
        clock_skew_ms: String(SKEW_MS),
        visit_id: VISIT,
      },
      {
        id: id(11),
        tenant_id: IDS.tenant,
        project_id: P,
        user_id: W,
        measured_at: new Date("2026-10-15T07:50:00Z"),
        clock_skew_ms: String(SKEW_MS),
        visit_id: null,
      },
    ]);
  });

  test("a repeated batch and a UUID twice in a batch are duplicates (G-3)", async () => {
    const res = await send([point(10), point(12), point(12)]);
    expect(res.json()).toEqual({ accepted: 1, duplicates: 2, skipped: 0 });
    const again = await send([point(12)]);
    expect(again.json()).toEqual({ accepted: 0, duplicates: 1, skipped: 0 });
    expect((await stored()).map((r) => r.id)).toEqual([id(10), id(11), id(12)]);
  });

  test("impossible points are skipped alone, the rest of the batch is stored", async () => {
    const res = await send([
      point(20),
      point(21, { source: "nearby" }),
      point(22, { lat: 91 }),
      point(23, { accuracy_m: -1 }),
      point(26, { accuracy_m: 1e300 }),
      point(27, { accuracy_m: 1e-50 }),
      // Later than the device clock of the request by more than 10 minutes.
      point(24, { measured_at: "2026-10-15T09:50:01+02:00" }),
      // Past the term of 90 days on the server clock.
      point(25, { measured_at: "2026-07-17T09:00:00+02:00" }),
    ]);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ accepted: 2, duplicates: 0, skipped: 6 });
    expect((await stored()).map((r) => r.id)).toContain(id(20));
    const [tiny] = await query<{ accuracy_m: number }>(
      h.db.ownerUrl,
      "SELECT accuracy_m FROM location_point WHERE id = $1",
      [id(27)],
    );
    expect(tiny?.accuracy_m).toBe(0);
    expect((await stored()).map((r) => r.id)).not.toContain(id(21));
    const log = h.sink.lines.find(
      (e) => e.msg === "location.points" && (e as { skipped?: number }).skipped === 6,
    );
    expect(log).toMatchObject({
      user_id: W,
      clock_skew_ms: SKEW_MS,
      skip_reasons: { source: 1, coordinates: 1, accuracy: 2, future: 1, expired: 1 },
    });
    expect(JSON.stringify(log)).not.toContain("52.2297");
  });

  test("a body not in the schema is 400 as a whole", async () => {
    const tooMany = Array.from({ length: 501 }, (_, i) => point(1000 + i));
    for (const [points, o] of [
      [tooMany, {}],
      [[point(30, { measured_at: "2026-10-15 09:10" })], {}],
      [[point(31, { measured_at: "2026-10-15T09:10:00" })], {}],
      [[{ ...point(32), lat: "52.2" }], {}],
      [[{ ...point(33), id: "not-a-uuid" }], {}],
      [[point(34)], { deviceTime: null }],
    ] as const) {
      const res = await send([...points], o);
      expect(res.statusCode, res.body).toBe(400);
    }
    expect((await stored()).map((r) => r.id)).not.toContain(id(34));
  });

  test("another project 403, the admin token 401 (G-6)", async () => {
    expect((await send([point(40)], { project: B.project })).statusCode).toBe(403);
    expect((await send([point(41)], { token: tokens.projectAdmin })).statusCode).toBe(401);
    expect((await stored()).map((r) => r.id)).not.toContain(id(40));
  });

  test("the points of another client stay in their project", async () => {
    await query(h.db.ownerUrl, "UPDATE project SET location_log_enabled = true WHERE id = $1", [
      B.project,
    ]);
    const res = await send([point(50)], { token: tokens.workerB, project: B.project });
    expect(res.json()).toEqual({ accepted: 1, duplicates: 0, skipped: 0 });
    // The same UUID from project A is a duplicate: nothing of B is changed or shown.
    expect((await send([point(50)])).json()).toEqual({ accepted: 0, duplicates: 1, skipped: 0 });
    const [row] = await query<{ project_id: string; user_id: string }>(
      h.db.ownerUrl,
      "SELECT project_id, user_id FROM location_point WHERE id = $1",
      [id(50)],
    );
    expect(row).toEqual({ project_id: B.project, user_id: B.worker.id });
  });
});

describe("GET /projects/{projectId}/location-points", () => {
  beforeAll(async () => {
    // A day of the project's time zone: 00:30 and 23:30 in Warsaw are 2026-10-15, 00:30 the next
    // day is not.
    await query(
      h.db.ownerUrl,
      `INSERT INTO location_point
         (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m, measured_at, clock_skew_ms)
       VALUES ($1, $4, $5, $6, 'visit_finish', 52.1, 21.1, 8, '2026-10-14T22:30:00Z', 0),
              ($2, $4, $5, $6, 'photo', 52.2, 21.2, 9, '2026-10-15T21:30:00Z', 0),
              ($3, $4, $5, $6, 'photo', 52.3, 21.3, 9, '2026-10-15T22:30:00Z', 0),
              ($7, $4, $5, $8, 'day_map', 52.4, 21.4, 30, '2026-10-15T09:00:00Z', 0)`,
      [id(60), id(61), id(62), IDS.tenant, P, W, id(63), OTHER],
    );
  });

  test("the Project admin gets the points of the day by time of measurement", async () => {
    const res = await day(tokens.projectAdmin, W);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      user_id: W,
      date: "2026-10-15",
      timezone: "Europe/Warsaw",
      truncated: false,
    });
    expect(body.points.map((p: Point) => p.id)).toEqual([
      id(60),
      id(10),
      id(12),
      id(20),
      id(27),
      id(11),
      id(61),
    ]);
    expect(body.points[0]).toEqual({
      id: id(60),
      source: "visit_finish",
      lat: 52.1,
      lon: 21.1,
      accuracy_m: 8,
      measured_at: "2026-10-14T22:30:00.000Z",
      visit_id: null,
    });
    // 09:30 in Warsaw: three points at the same time go by id, the one at 09:50 after them.
    expect(body.points[1].visit_id).toBe(VISIT);
    const next = await day(tokens.projectAdmin, W, "2026-10-16");
    expect(next.json().points.map((p: Point) => p.id)).toEqual([id(62)]);
    expect((await day(tokens.projectAdmin, OTHER)).json().points).toHaveLength(1);
  });

  test("a supervisor sees their subtree only (G-6)", async () => {
    const own = await day(tokens.supervisor, W);
    expect(own.statusCode).toBe(200);
    expect(own.json().points).toHaveLength(7);
    expect((await day(tokens.supervisor, S)).json().points).toEqual([]);
    expect((await day(tokens.supervisor, OTHER)).statusCode).toBe(404);
  });

  test("the observer and Platform admin 403, a stranger or another client 404 (В3)", async () => {
    expect((await day(tokens.observer, W)).statusCode).toBe(403);
    expect((await day(tokens.platformAdmin, W)).statusCode).toBe(403);
    expect((await day(tokens.projectAdmin, B.worker.id)).statusCode).toBe(404);
    expect((await day(tokens.projectAdmin, W, "2026-10-16", B.project)).statusCode).toBe(404);
    expect((await day(tokens.projectAdmin, W, "2026-02-30")).statusCode).toBe(400);
  });

  test("the log off hides the day; the points stay (В6)", async () => {
    await setEnabled(false);
    const res = await day(tokens.projectAdmin, W);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "location_log_disabled" });
    expect((await send([point(70)])).json()).toEqual({ accepted: 0, duplicates: 0, skipped: 1 });
    await setEnabled(true);
    expect((await day(tokens.projectAdmin, W)).json().points).toHaveLength(7);
  });
});

describe("limits and the deactivated staff member", () => {
  test("more than 2000 points of a day are cut, `truncated` says so", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO location_point
         (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m, measured_at, clock_skew_ms)
       SELECT gen_random_uuid(), $1, $2, $3, 'day_map', 52, 21, 10,
              '2026-10-20T08:00:00Z'::timestamptz + n * interval '1 second', 0
         FROM generate_series(1, 2001) AS n`,
      [IDS.tenant, P, W],
    );
    const res = await day(tokens.projectAdmin, W, "2026-10-20");
    expect(res.json().points).toHaveLength(2000);
    expect(res.json().truncated).toBe(true);
  });

  test("the upload-only token of a deactivated staff member sends points (ADR-0038)", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: {
        email: USERS.fieldWorker.email,
        password: PASSWORD,
        device: {
          device_id: "loc-install-2",
          model: "Pixel",
          os_version: "Android 15",
          app_version: "0.1.0",
        },
      },
    });
    expect(login.statusCode).toBe(200);
    expect(await h.accounts.deactivate(W)).toMatchObject({ found: true, changed: true });
    const limited = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(limited.json().upload_until).toEqual(expect.any(String));
    const token = limited.json().access_token;
    expect((await send([point(80)], { token })).json()).toEqual({
      accepted: 1,
      duplicates: 0,
      skipped: 0,
    });
  });
});
