// Task 3.6, S3-3…S3-5: what slice 3 adds to visits in the admin API against a migrated Postgres —
// the plan link, duration with its flag, geofence, cancellation with the reason's name, the
// correction and the clock skew in the list and the card, the status and plan filters.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { OUTLET, seedVisits, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;
const STANDARD = readFileSync(
  resolve(import.meta.dirname, "../../../../../contracts/fixtures/configs/standard_visit.json"),
  "utf8",
);

const V = {
  /** Planned, 2 minutes of a 5–120 minute template, 300 m out, corrected, clock 15 min ahead. */
  planned: "0e000000-0000-4000-8000-000000000030",
  /** Cancelled with a reason and a comment, unplanned. */
  cancelled: "0e000000-0000-4000-8000-000000000031",
  /** 3 hours of the same template: longer than 120 minutes, inside the geofence. */
  long: "0e000000-0000-4000-8000-000000000032",
};
const PLAN = "0a000000-0000-4000-8000-000000000030";

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  const a = [IDS.tenant, P, USERS.fieldWorker.id, OUTLET.a];
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 3, $3::jsonb, $4)`,
    [IDS.tenant, P, STANDARD, USERS.projectAdmin.id],
  );
  const [rule] = await query<{ id: string }>(
    db.ownerUrl,
    `INSERT INTO visit_plan_rule (tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
     VALUES ($1, $2, $3, $4, '{7}', '2026-10-18') RETURNING id`,
    a,
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
     VALUES ($5, $1, $2, $3, $4, '2026-10-18', $6)`,
    [...a, PLAN, rule?.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, started_latitude, started_longitude,
                        local_date, device_time, received_at, content_hash, revision,
                        visit_plan_id, duration_seconds, distance_m, outside_geofence, corrected_at)
     VALUES ($5, $1, $2, $3, $4, 3, 'standard_visit', 'completed', '2026-10-18T08:00:00Z',
             '2026-10-18T08:02:00Z', 52.23, 21.01, '2026-10-18', '2026-10-18T08:18:00Z',
             '2026-10-18T08:03:00Z', 'h-planned', 2, $6, 120, 300, true, '2026-10-18T09:30:00Z')`,
    [...a, V.planned, PLAN],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, local_date, device_time, received_at, content_hash,
                        duration_seconds, cancel_reason_key, cancel_comment, cancelled_at)
     VALUES ($5, $1, $2, $3, $4, 3, 'standard_visit', 'cancelled', '2026-10-19T08:00:00Z',
             '2026-10-19', '2026-10-19T08:06:00Z', '2026-10-19T08:06:30Z', 'h-cancelled', 120,
             'outlet_closed', 'Closed for inventory', '2026-10-19T08:05:00Z')`,
    [...a, V.cancelled],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, local_date, device_time, received_at,
                        content_hash, duration_seconds, distance_m, outside_geofence)
     VALUES ($5, $1, $2, $3, $4, 3, 'standard_visit', 'completed', '2026-10-19T10:00:00Z',
             '2026-10-19T13:00:00Z', '2026-10-19', '2026-10-19T13:01:00Z', '2026-10-19T13:01:00Z',
             'h-long', 10800, 40, false)`,
    [...a, V.long],
  );
}

let h: Harness;
let token = "";

beforeAll(async () => {
  h = await harness(undefined, { seed });
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  token = res.json().access_token;
});

afterAll(async () => {
  await h?.close();
});

const get = (path: string) =>
  h.app.inject({
    method: "GET",
    url: `${API}/projects/${P}${path}`,
    headers: { authorization: `Bearer ${token}` },
  });

async function list(filter = ""): Promise<Record<string, unknown>[]> {
  const res = await get(`/visits?limit=200${filter}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json().visits;
}

describe("the list", () => {
  test("carries the plan link, duration with its flag, geofence and correction", async () => {
    const rows = new Map((await list()).map((v) => [v.id, v]));
    expect(rows.get(V.planned)).toMatchObject({
      status: "completed",
      planned: true,
      duration_seconds: 120,
      duration_flag: "short",
      outside_geofence: true,
      corrected_at: "2026-10-18T09:30:00.000Z",
    });
    expect(rows.get(V.long)).toMatchObject({
      planned: false,
      duration_seconds: 10800,
      duration_flag: "long",
      outside_geofence: false,
      corrected_at: null,
    });
    expect(rows.get(V.cancelled)).toMatchObject({
      status: "cancelled",
      planned: false,
      finished_at: null,
      // Two minutes is under the template minimum, but a cancelled visit is not flagged.
      duration_seconds: 120,
      duration_flag: null,
    });
    // A visit of slice 1: none of the new fields, and its version has no template.
    expect(rows.get(VISIT.worker)).toMatchObject({
      planned: false,
      duration_seconds: null,
      duration_flag: null,
      outside_geofence: null,
      corrected_at: null,
    });
  });

  test("filters by status and by plan", async () => {
    expect((await list("&status=cancelled")).map((v) => v.id)).toEqual([V.cancelled]);
    expect((await list("&planned=true")).map((v) => v.id)).toEqual([V.planned]);
    const unplanned = (await list("&planned=false")).map((v) => v.id);
    expect(unplanned).toContain(V.cancelled);
    expect(unplanned).not.toContain(V.planned);
    expect((await list("&status=completed&planned=true")).map((v) => v.id)).toEqual([V.planned]);
    expect(await list("&status=in_progress")).toEqual([]);
  });

  test("the filters page with the cursor", async () => {
    const first = await get("/visits?limit=1&status=completed&from=2026-10-18");
    expect(first.json().visits.map((v: { id: string }) => v.id)).toEqual([V.long]);
    const next = await get(
      `/visits?limit=1&status=completed&from=2026-10-18&cursor=${first.json().next_cursor}`,
    );
    expect(next.json().visits.map((v: { id: string }) => v.id)).toEqual([V.planned]);
    expect(next.json().next_cursor).toBeNull();
  });

  test("a filter off the contract is 400", async () => {
    for (const q of ["status=done", "planned=yes"]) {
      expect((await get(`/visits?${q}`)).statusCode, q).toBe(400);
    }
  });
});

describe("the card", () => {
  test("of a planned, corrected visit: distance, flags, revision and the clock skew", async () => {
    const res = await get(`/visits/${V.planned}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      planned: true,
      revision: 2,
      corrected_at: "2026-10-18T09:30:00.000Z",
      duration_seconds: 120,
      duration_flag: "short",
      distance_m: 300,
      outside_geofence: true,
      clock_skew_seconds: 900,
      clock_skew_flagged: true,
      cancel_reason: null,
      cancel_comment: null,
      cancelled_at: null,
      template: { key: "standard_visit", min_minutes: 5, max_minutes: 120 },
    });
  });

  test("of a cancelled visit: the reason by its current name, comment and time", async () => {
    const res = await get(`/visits/${V.cancelled}`);
    expect(res.json()).toMatchObject({
      status: "cancelled",
      finished_at: null,
      cancel_reason: { key: "outlet_closed", name: "Outlet closed" },
      cancel_comment: "Closed for inventory",
      cancelled_at: "2026-10-19T08:05:00.000Z",
      clock_skew_seconds: -30,
      clock_skew_flagged: false,
      distance_m: null,
      outside_geofence: null,
      answers: [],
      photos: [],
    });
    await query(
      h.db.ownerUrl,
      "UPDATE cancel_reason SET name = 'Closed', active = false WHERE project_id = $1 AND key = 'outlet_closed'",
      [P],
    );
    expect((await get(`/visits/${V.cancelled}`)).json().cancel_reason).toEqual({
      key: "outlet_closed",
      name: "Closed",
    });
  });

  test("of a slice 1 visit: no template bounds, no flags", async () => {
    const res = await get(`/visits/${VISIT.worker}`);
    expect(res.json()).toMatchObject({
      planned: false,
      template: null,
      duration_flag: null,
      distance_m: null,
      cancel_reason: null,
      clock_skew_flagged: false,
    });
  });
});
