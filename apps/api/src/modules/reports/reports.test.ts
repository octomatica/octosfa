// Running reports over the marts (task 5.4, ADR-0065): the standard templates on known rows, the
// supervisor's subtree (S5-8), tenant isolation, SQL safety (S5-C1) and refusals.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  instantiateReportTemplate,
  parseReportTemplate,
  type ReportBindings,
  type ReportDefinition,
} from "@sfa/config";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** 12:00 in Warsaw: today of the project is 2026-10-15. */
const START = new Date("2026-10-15T10:00:00Z");

const OTHER = {
  tenant: "0d000000-0000-4000-8000-000000000001",
  project: "0d000000-0000-4000-8000-000000000002",
};

const W = USERS.fieldWorker.id;
const X = USERS.twoProjects.id;
const S = USERS.supervisor.id;
const N = USERS.noPassword.id;

const O1 = "0e000000-0000-4000-8000-000000000001";
const O2 = "0e000000-0000-4000-8000-000000000002";
const P1 = "0f000000-0000-4000-8000-000000000001";
const P2 = "0f000000-0000-4000-8000-000000000002";
const V1 = "1a000000-0000-4000-8000-000000000001";
const V2 = "1a000000-0000-4000-8000-000000000002";
const V3 = "1a000000-0000-4000-8000-000000000003";
const V4 = "1a000000-0000-4000-8000-000000000004";
const PL = (n: number) => `1b000000-0000-4000-8000-00000000000${n}`;
const REPORT = "1c000000-0000-4000-8000-000000000001";
const OTHER_REPORT = "1c000000-0000-4000-8000-000000000002";

const template = (file: string) =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../../contracts/report-templates/${file}.json`, import.meta.url),
      "utf8",
    ),
  );

/** The views of a standard template bound like the demo project. */
function views(file: string, bindings: ReportBindings = {}): ReportDefinition[] {
  const parsed = parseReportTemplate(template(file));
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const result = instantiateReportTemplate(parsed.value, bindings);
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.views;
}

const DEMO = { availability: "on_shelf", price: "shelf_price", rrp: "rrp", promo: "promo_period" };

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  const document = JSON.parse(
    readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
  );
  await owner(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, $3::jsonb, $4)`,
    [T, P, JSON.stringify({ ...document, config_version: 1 }), USERS.projectAdmin.id],
  );
  await owner(
    `UPDATE project SET current_config_version_id = (SELECT id FROM config_version WHERE project_id = $1) WHERE id = $1`,
    [P],
  );
  await owner(
    `INSERT INTO product_attribute (tenant_id, project_id, key, name) VALUES ($1, $2, 'rrp', 'RRP')`,
    [T, P],
  );
  await owner(
    `INSERT INTO outlet_attribute (tenant_id, project_id, key, name, active)
     VALUES ($1, $2, 'Format', 'Format', true), ($1, $2, 'old', 'Old', false)`,
    [T, P],
  );
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
  await owner("INSERT INTO tenant (id, name) VALUES ($1, 'Other')", [OTHER.tenant]);
  await owner(
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'Other Merch', 'Europe/Warsaw')`,
    [OTHER.project, OTHER.tenant],
  );

  // Dimensions.
  for (const [user, role, supervisor] of [
    [W, "field_worker", S],
    [X, "field_worker", null],
    [S, "supervisor", null],
    [N, "field_worker", null],
    [USERS.observer.id, "observer", null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [T, P, user, `name-${user.slice(-1)}`, role, supervisor],
    );
  }
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, attributes, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'North', 'Europe/Warsaw', '{"Format":"hyper"}', true),
            ($1, $2, $4, 'O2', 'Shop Two', 'Biedronka', 'South', 'Europe/Warsaw', '{"Format":"super"}', true)`,
    [T, P, O1, O2],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, attributes, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', '{"rrp":"5.00"}', true),
            ($1, $2, $4, 'P2', 'Water', '{"rrp":"2,00"}', true)`,
    [T, P, P1, P2],
  );

  // Visits: V1 planned and V2 unplanned of W, V3 cancelled and V4 of X.
  const visit = (
    id: string,
    user: string,
    outlet: string,
    date: string,
    status: string,
    extra: { plan?: string; duration?: number; outside?: boolean | null; corrected?: boolean } = {},
  ) =>
    owner(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, supervisor_id, outlet_id,
         config_version, template_key, visit_plan_id, status, cancel_reason_key, started_at, finished_at,
         duration_seconds, outside_geofence, revision, corrected_at, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'merch_visit', $8, $9, $10, $11, $11, $12, $13, 1, $14, $11)`,
      [
        T,
        P,
        id,
        date,
        user,
        user === W ? S : null,
        outlet,
        extra.plan ?? null,
        status,
        status === "cancelled" ? "closed" : null,
        `${date}T08:00:00Z`,
        extra.duration ?? null,
        extra.outside ?? null,
        extra.corrected ? `${date}T12:00:00Z` : null,
      ],
    );
  await visit(V1, W, O1, "2026-10-14", "completed", { plan: PL(1), duration: 600, outside: false });
  await visit(V2, W, O2, "2026-10-15", "completed", {
    duration: 1200,
    outside: true,
    corrected: true,
  });
  await visit(V3, X, O1, "2026-10-15", "cancelled", { plan: PL(3) });
  await visit(V4, X, O2, "2026-10-13", "completed", { duration: 300 });

  // Plan: PL1 done, PL2 and PL4 missed, PL3 (cancelled visit) and PL5 — today.
  for (const [n, user, outlet, date, visitId, status] of [
    [1, W, O1, "2026-10-14", V1, "completed"],
    [2, W, O2, "2026-10-13", null, null],
    [3, X, O1, "2026-10-15", V3, "cancelled"],
    [4, X, O2, "2026-10-12", null, null],
    [5, W, O1, "2026-10-15", null, null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id, visit_id, visit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [T, P, PL(n), date, user, outlet, visitId, status],
    );
  }

  // Answers.
  const answer = (
    visitId: string,
    user: string,
    outlet: string,
    date: string,
    key: string,
    product: string | null,
    v: { bool?: boolean; num?: string; option?: string; from?: string; to?: string },
  ) =>
    owner(
      `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, product_id,
         question_key, val_bool, val_num, val_option, val_date_from, val_date_to)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        T,
        P,
        visitId,
        date,
        user,
        outlet,
        product,
        key,
        v.bool ?? null,
        v.num ?? null,
        v.option ?? null,
        v.from ?? null,
        v.to ?? null,
      ],
    );
  await answer(V1, W, O1, "2026-10-14", "on_shelf", P1, { bool: true });
  await answer(V1, W, O1, "2026-10-14", "on_shelf", P2, { bool: false });
  await answer(V1, W, O1, "2026-10-14", "shelf_price", P1, { num: "5.50" });
  await answer(V1, W, O1, "2026-10-14", "shelf_price", P2, { num: "1.80" });
  await answer(V2, W, O2, "2026-10-15", "on_shelf", P1, { bool: false });
  await answer(V2, W, O2, "2026-10-15", "on_shelf", P2, { bool: false });
  await answer(V2, W, O2, "2026-10-15", "shelf_price", P1, { num: "4.50" });
  await answer(V4, X, O2, "2026-10-13", "on_shelf", P1, { bool: true });
  await answer(V4, X, O2, "2026-10-13", "shelf_price", P1, { num: "5.00" });
  await answer(V1, W, O1, "2026-10-14", "promo_period", null, {
    from: "2026-10-10",
    to: "2026-10-20",
  });
  await answer(V4, X, O2, "2026-10-13", "promo_period", null, {
    from: "2026-10-01",
    to: "2026-10-05",
  });
  await answer(V1, W, O1, "2026-10-14", "shelf_condition", null, { option: "good" });
  await answer(V2, W, O2, "2026-10-15", "shelf_condition", null, { option: "gaps" });
  await answer(V4, X, O2, "2026-10-13", "shelf_condition", null, { option: "good" });
  await answer(V1, W, O1, "2026-10-14", "pos_types", null, { option: "wobbler" });
  await answer(V1, W, O1, "2026-10-14", "pos_types", null, { option: "poster" });
  await answer(V2, W, O2, "2026-10-15", "pos_types", null, { option: "poster" });

  // Photos: two of V1, one of V2, one of V4 (X, outside the supervisor's subtree).
  for (const [visitId, user, outlet, date, key, taken] of [
    [V1, W, O1, "2026-10-14", "shelf_photo_before", "2026-10-14T08:01:00Z"],
    [V1, W, O1, "2026-10-14", "shelf_photo_after", "2026-10-14T08:09:00Z"],
    [V2, W, O2, "2026-10-15", "shelf_photo_before", "2026-10-15T08:01:00Z"],
    [V4, X, O2, "2026-10-13", "shelf_photo_after", "2026-10-13T08:05:00Z"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, source, taken_at, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'camera', $9, 'k')`,
      [T, P, randomUUID(), visitId, date, user, outlet, key, taken],
    );
  }

  // Tasks: T1 overdue, T2 done, T4 open not due, of W; T3 cancelled, of X.
  for (const [assignee, created, due, status] of [
    [W, "2026-10-14", "2026-10-14", "open"],
    [W, "2026-10-15", "2026-10-16", "done"],
    [X, "2026-10-15", "2026-10-16", "cancelled"],
    [W, "2026-10-10", "2026-10-20", "open"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_task (tenant_id, project_id, task_id, author_id, assignee_id, outlet_id, created_at,
         created_date, due_date, status, photo_required)
       VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $7::date, $8, $9, false)`,
      [T, P, randomUUID(), S, assignee, O1, created, due, status],
    );
  }

  await owner(
    `INSERT INTO user_sync_state (tenant_id, project_id, user_id, last_pull_at)
     VALUES ($1, $2, $3, '2026-10-15T09:30:00Z')`,
    [T, P, W],
  );

  // Reports: one in the project, one in the other project of the tenant.
  await owner(
    `INSERT INTO report (id, tenant_id, project_id, template_key, views)
     VALUES ($1, $2, $3, 'plan_completion', $4::jsonb), ($5, $2, $6, 'plan_completion', $4::jsonb)`,
    [REPORT, T, P, JSON.stringify(views("plan-completion")), OTHER_REPORT, IDS.otherProject],
  );

  // Rows of other projects that must never show: another tenant and another project of this one.
  for (const [tenant, project] of [
    [OTHER.tenant, OTHER.project],
    [T, IDS.otherProject],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, config_version,
         template_key, status, started_at, revision, received_at)
       VALUES ($1, $2, $3, '2026-10-15', $4, $5, 1, 'merch_visit', 'completed', now(), 1, now())`,
      [tenant, project, randomUUID(), W, O1],
    );
    await owner(
      `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, product_id,
         question_key, val_bool)
       VALUES ($1, $2, $3, '2026-10-15', $4, $5, $6, 'on_shelf', false)`,
      [tenant, project, randomUUID(), W, O1, P1],
    );
  }
}

let h: Harness;
const tokens = { admin: "", platform: "", supervisor: "", observer: "" };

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
  h = await harness(undefined, { seed, start: START });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
});

afterAll(async () => {
  await h?.close();
});

type Result = {
  columns: { field: string; type: string; currency: string | null; options: unknown }[];
  rows: (string | number | boolean | null)[][];
  labels: Record<string, string>;
  truncated: boolean;
};

function run(definition: unknown, token = tokens.admin, screen: object = {}, project = P) {
  return h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${project}/report-runs`,
    headers: { authorization: `Bearer ${token}` },
    payload: { definition, ...screen },
  });
}

async function ok(definition: unknown, token = tokens.admin, screen: object = {}): Promise<Result> {
  const res = await run(definition, token, screen);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const round = (v: unknown) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);
const rounded = (r: Result) => r.rows.map((row) => row.map(round));

describe("standard reports on known rows", () => {
  test("plan completion: plan, done, missed, % and cancelled by staff and day; KPI matches", async () => {
    const [pivot, kpi, reasons] = views("plan-completion");
    const r = await ok(pivot);
    expect(r.columns.map((c) => c.field)).toEqual([
      "sys.user",
      "sys.date",
      "sys.planned_visits",
      "sys.plan_done_visits",
      "sys.plan_missed_visits",
      "sys.plan_completion",
      "sys.cancelled_visits",
    ]);
    // Sorted by the name of the staff member, then by date.
    expect(rounded(r)).toEqual([
      [W, "2026-10-13", 1, 0, 1, 0, 0],
      [W, "2026-10-14", 1, 1, 0, 100, 0],
      [W, "2026-10-15", 1, 0, 0, null, 0],
      [X, "2026-10-12", 1, 0, 1, 0, 0],
      [X, "2026-10-15", 1, 0, 0, null, 1],
    ]);
    expect(r.labels[W]).toBe("name-5");
    // Today's planned visits without a visit are neither done nor missed (S5-3).
    const total = await ok(kpi);
    expect(rounded(total)).toEqual([[33.33]]);
    const byReason = await ok(reasons);
    expect(byReason.rows).toEqual([["closed", 1]]);
  });

  test("team activity: rows of the staff, with their visits today and last sync", async () => {
    const [table] = views("team-activity");
    const r = await ok(table);
    expect(r.rows.map((row) => row[0])).toEqual(
      [N, S, W, X].sort((a, b) => `name-${a.slice(-1)}`.localeCompare(`name-${b.slice(-1)}`)),
    );
    const w = r.rows.find((row) => row[0] === W);
    expect(w).toEqual([
      W,
      1,
      "2026-10-15T08:00:00.000Z",
      "2026-10-15T08:00:00.000Z",
      1200,
      100,
      "2026-10-15T09:30:00.000Z",
    ]);
    const x = r.rows.find((row) => row[0] === X);
    expect(x).toEqual([X, 0, null, null, null, null, null]);
    expect(r.rows.find((row) => row[0] === USERS.observer.id)).toBeUndefined();
  });

  test("availability: OOS by SKU, chain and region; line by week", async () => {
    const [pivot, line] = views("availability", DEMO);
    const r = await ok(pivot);
    expect(rounded(r)).toEqual([
      [P2, "Biedronka", "South", 100, 1],
      [P2, "Zabka", "North", 100, 1],
      [P1, "Biedronka", "South", 50, 2],
      [P1, "Zabka", "North", 0, 1],
    ]);
    const weeks = await ok(line);
    expect(rounded(weeks)).toEqual([["2026-10-12", 60]]);
  });

  test("prices: min, average, max and deviation from the RRP attribute", async () => {
    const [pivot] = views("prices", DEMO);
    const r = await ok(pivot);
    expect(r.columns[2]).toMatchObject({ type: "money", currency: "PLN" });
    expect(rounded(r)).toEqual([
      [P1, "Biedronka", 4.5, 4.75, 5, -5],
      [P1, "Zabka", 5.5, 5.5, 5.5, 10],
      [P2, "Zabka", 1.8, 1.8, 1.8, -10],
    ]);
    const [withoutRrp] = views("prices", { price: "shelf_price" });
    expect((await ok(withoutRrp)).columns).toHaveLength(5);
  });

  test("promo: outlets with a promo active on the day, its period and the photos of those visits", async () => {
    const [table] = views("promo", DEMO);
    const r = await ok(table);
    expect(r.rows).toEqual([[O1, "Zabka", "2026-10-10/2026-10-20", 2]]);
    const early = await ok(table, tokens.admin, { date: "2026-10-03" });
    expect(early.rows).toEqual([[O2, "Biedronka", "2026-10-01/2026-10-05", 1]]);
  });

  test("tasks: set in the period — done, overdue, cancelled and %", async () => {
    const [table] = views("tasks");
    const r = await ok(table);
    expect(rounded(r)).toEqual([
      [W, 3, 1, 1, 0, 33.33],
      [X, 1, 0, 0, 1, null],
    ]);
  });

  test("photos: the feed of the period, newest first", async () => {
    const [feed] = views("photos");
    const r = await ok(feed);
    expect(r.rows).toHaveLength(4);
    expect(r.rows.map((row) => row[1])).toEqual([V2, V1, V1, V4]);
    expect(r.rows[0]?.[6]).toBe("shelf_photo_before");
    expect(r.labels[O2]).toBe("Shop Two");
  });

  test("a stored report runs by id; another project's report is not found", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${REPORT}/run`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: { view: 1 },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(rounded(res.json())).toEqual([[33.33]]);
    const other = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${OTHER_REPORT}/run`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: {},
    });
    expect(other.statusCode).toBe(404);
    const noView = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${REPORT}/run`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: { view: 2 },
    });
    expect(noView.statusCode).toBe(200);
    const tooFar = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${REPORT}/run`,
      headers: { authorization: `Bearer ${tokens.platform}` },
      payload: { view: 1, period: { from: "2026-10-14", to: "2026-10-14" } },
    });
    expect(rounded(tooFar.json())).toEqual([[100]]);
  });

  test("the journal notes each run without filter values", async () => {
    await ok(views("availability", DEMO)[0], tokens.admin, {
      filters: { field: "attr.outlet.chain", op: "eq", value: "secret-chain" },
    });
    const line = h.sink.lines.filter((l) => l.event === "reports.query").at(-1);
    expect(line).toMatchObject({
      user_id: USERS.projectAdmin.id,
      project_id: P,
      report: "definition",
      view: "pivot",
      heavy: true,
      outcome: "ok",
      rows: 0,
    });
    expect(JSON.stringify(line)).not.toContain("secret-chain");
  });
});

describe("questions and filters", () => {
  test("share of options: select and multiselect against the answers of the group", async () => {
    const select = await ok({
      schema_version: 1,
      title: "Shelf condition",
      view: "pivot",
      rows: ["q.shelf_condition"],
      metrics: [
        { field: "q.shelf_condition", agg: "share" },
        { field: "q.shelf_condition", agg: "count" },
      ],
    });
    expect(rounded(select)).toEqual([
      ["gaps", 33.33, 1],
      ["good", 66.67, 2],
    ]);
    expect(select.columns[0]?.options).toMatchObject({ good: expect.any(String) });
    const multi = await ok({
      schema_version: 1,
      title: "POS",
      view: "pivot",
      rows: ["q.pos_types"],
      metrics: [
        { field: "q.pos_types", agg: "share" },
        { field: "q.pos_types", agg: "count" },
      ],
    });
    expect(rounded(multi)).toEqual([
      ["poster", 100, 2],
      ["wobbler", 50, 1],
    ]);
  });

  test("a question filter limits visits of other sources; a median of money", async () => {
    const r = await ok({
      schema_version: 1,
      title: "Visits with good shelves",
      view: "table",
      rows: ["sys.user"],
      metrics: [{ field: "sys.visits" }, { field: "q.shelf_price", agg: "median" }],
      filters: { field: "q.shelf_condition", op: "eq", value: "good" },
    });
    expect(rounded(r)).toEqual([
      [W, 1, 3.65],
      [X, 1, 5],
    ]);
  });

  test("attributes, booleans, ids and dates as filters", async () => {
    const def = (filters: unknown) => ({
      schema_version: 1,
      title: "Visits",
      view: "kpi",
      metrics: [{ field: "sys.visits" }],
      filters,
    });
    const count = async (filters: unknown) => (await ok(def(filters))).rows[0]?.[0];
    expect(await count({ field: "attr.outlet.Format", op: "eq", value: "hyper" })).toBe(1);
    expect(await count({ field: "attr.outlet.chain", op: "nin", value: ["Zabka"] })).toBe(2);
    expect(await count({ field: "sys.planned", op: "eq", value: true })).toBe(1);
    expect(await count({ field: "sys.user", op: "in", value: [X] })).toBe(1);
    expect(await count({ field: "sys.outlet", op: "neq", value: O1 })).toBe(2);
    expect(await count({ field: "sys.date", op: "gte", value: "2026-10-14" })).toBe(2);
    expect(await count({ field: "sys.date", op: "lt", value: { relative: "today" } })).toBe(2);
    expect(await count({ field: "sys.date", op: "in", value: ["2026-10-13", "2026-10-15"] })).toBe(
      2,
    );
    expect(
      await count({
        any: [
          { field: "sys.visit_status", op: "eq", value: "cancelled" },
          { not: { field: "q.on_shelf", op: "eq", value: true } },
        ],
      }),
      // Visits counts completed ones: V3 is cancelled, V2 has no SKU on the shelf.
    ).toBe(1);
    expect(
      await count({
        field: "sys.date",
        op: "between",
        value: { from: { relative: "prev_month" }, to: "2026-10-13" },
      }),
    ).toBe(1);
    expect(
      await count({ field: "q.shelf_price", op: "between", value: { from: 5, to: "6" } }),
    ).toBe(2);
  });

  test("sum and share_true; a per-SKU dimension next to per-SKU answers counts each SKU once", async () => {
    const r = await ok({
      schema_version: 1,
      title: "T",
      view: "pivot",
      rows: ["q.on_shelf"],
      metrics: [
        { field: "q.shelf_price", agg: "sum" },
        { field: "q.shelf_price", agg: "count" },
      ],
    });
    expect(rounded(r)).toEqual([
      [false, 6.3, 2],
      [true, 10.5, 2],
    ]);
    const share = await ok({
      schema_version: 1,
      title: "T",
      view: "kpi",
      metrics: [{ field: "q.on_shelf", agg: "share_true" }],
    });
    expect(rounded(share)).toEqual([[40]]);
  });

  test("week and month grains, supervisor dimension, photo question metrics", async () => {
    const r = await ok({
      schema_version: 1,
      title: "By month",
      view: "chart",
      chart: "bar",
      rows: [{ field: "sys.date", grain: "month" }],
      columns: ["sys.supervisor"],
      metrics: [
        { field: "sys.visits" },
        { field: "q.shelf_photo_before", agg: "share_visits" },
        { field: "q.shelf_photo_before", agg: "count" },
      ],
    });
    expect(rounded(r)).toEqual([
      ["2026-10-01", S, 2, 100, 2],
      ["2026-10-01", null, 1, 0, 0],
    ]);
  });
});

describe("rights and scope (S5-8)", () => {
  test("a supervisor sees only their subtree, whatever the filters", async () => {
    const [pivot] = views("availability", DEMO);
    const r = await ok(pivot, tokens.supervisor, {
      filters: { field: "sys.user", op: "in", value: [X, W] },
    });
    // Ties of the sort by OOS go by the SKU name: Cola before Water.
    expect(rounded(r)).toEqual([
      [P1, "Biedronka", "South", 100, 1],
      [P2, "Biedronka", "South", 100, 1],
      [P2, "Zabka", "North", 100, 1],
      [P1, "Zabka", "North", 0, 1],
    ]);
    const [tasks] = views("tasks");
    expect((await ok(tasks, tokens.supervisor)).rows.map((row) => row[0])).toEqual([W]);
    const [team] = views("team-activity");
    expect((await ok(team, tokens.supervisor)).rows.map((row) => row[0]).sort()).toEqual(
      [S, W].sort(),
    );
    const [feed] = views("photos");
    const photos = await ok(feed, tokens.supervisor);
    expect(photos.rows.map((row) => row[1])).toEqual([V2, V1, V1]);
    const [plan] = views("plan-completion");
    const users = (await ok(plan, tokens.supervisor)).rows.map((row) => row[0]);
    expect([...new Set(users)]).toEqual([W]);
  });

  test("the observer — the whole project; an invisible project — 404", async () => {
    const [kpi] = views("plan-completion").slice(1);
    expect((await ok(kpi, tokens.observer)).rows).toEqual((await ok(kpi)).rows);
    expect((await run(kpi, tokens.observer, {}, OTHER.project)).statusCode).toBe(404);
    expect((await run(kpi, tokens.admin, {}, OTHER.project)).statusCode).toBe(404);
    expect((await run(kpi, tokens.admin, {}, IDS.otherProject)).statusCode).toBe(404);
  });

  test("rows of another tenant and another project never show", async () => {
    const count = await ok({
      schema_version: 1,
      title: "All",
      view: "kpi",
      metrics: [{ field: "q.on_shelf", agg: "count" }],
    });
    expect(count.rows).toEqual([[5]]);
    const visits = await ok(
      { schema_version: 1, title: "All", view: "kpi", metrics: [{ field: "sys.visits" }] },
      tokens.platform,
    );
    expect(visits.rows).toEqual([[3]]);
  });
});

describe("refusals (S5-C1)", () => {
  const base = { schema_version: 1, title: "T", view: "table", rows: ["sys.user"] };

  test.each([
    ["an unknown field", { ...base, rows: ["attr.outlet.nope"] }, "rows.0: Unknown field"],
    [
      "an agg that does not fit the type",
      { ...base, metrics: [{ field: "q.on_shelf", agg: "avg" }] },
      "metrics.0.agg: avg does not apply to a boolean question",
    ],
    [
      "a system metric with an agg",
      { ...base, metrics: [{ field: "sys.visits", agg: "count" }] },
      "metrics.0.agg",
    ],
    [
      "a question without an agg",
      { ...base, metrics: [{ field: "q.on_shelf" }] },
      "metrics.0.agg: q.on_shelf needs an agg",
    ],
    [
      "a SKU with a plan metric",
      { ...base, rows: ["sys.product"], metrics: [{ field: "sys.planned_visits" }] },
      "rows.0: sys.product cannot be combined with plan metrics",
    ],
    [
      "a number question as a dimension",
      { ...base, rows: ["q.shelf_price"] },
      "q.shelf_price is not a dimension",
    ],
    [
      "share without its dimension",
      { ...base, metrics: [{ field: "q.shelf_condition", agg: "share" }] },
      "share needs q.shelf_condition as a dimension",
    ],
    [
      "a sort by a field that is not a dimension",
      { ...base, sort: [{ field: "sys.outlet", dir: "asc" }] },
      "sort.0.field",
    ],
    [
      "a metric in the filter",
      { ...base, filters: { field: "sys.visits", op: "gt", value: 1 } },
      "filters.field: sys.visits is a metric",
    ],
    [
      "not a UUID",
      { ...base, filters: { field: "sys.user", op: "eq", value: "x' OR 1=1 --" } },
      "filters.value: Expected a UUID",
    ],
    [
      "not a date",
      { ...base, filters: { field: "sys.date", op: "eq", value: "2026-02-30" } },
      "Expected a date",
    ],
    [
      "active_on on a date field",
      { ...base, filters: { field: "sys.date", op: "active_on", value: "2026-10-01" } },
      "active_on is for a daterange question",
    ],
    [
      "a daterange compared by eq",
      { ...base, filters: { field: "q.promo_period", op: "eq", value: "2026-10-01" } },
      "takes only active_on",
    ],
    [
      "an option the question has not",
      { ...base, filters: { field: "q.shelf_condition", op: "eq", value: "nope" } },
      "Not an option of q.shelf_condition",
    ],
    [
      "a text question in the filter",
      { ...base, filters: { field: "q.comment", op: "eq", value: "x" } },
      "A text question cannot be filtered",
    ],
    [
      "a list for eq",
      { ...base, filters: { field: "attr.outlet.chain", op: "eq", value: ["a"] } },
      "eq takes one value",
    ],
    [
      "a per-SKU question as a dimension of visits",
      { ...base, rows: ["q.on_shelf"], metrics: [{ field: "sys.visits" }] },
      "q.on_shelf cannot be combined with",
    ],
    [
      "a per-SKU question as a dimension of photos",
      { ...base, rows: ["q.on_shelf"], metrics: [{ field: "sys.photos" }] },
      "q.on_shelf cannot be combined with",
    ],
    [
      "a per-SKU question as a dimension of a question without SKU",
      { ...base, rows: ["q.on_shelf"], metrics: [{ field: "q.shelf_condition", agg: "count" }] },
      "q.on_shelf cannot be combined with",
    ],
    ["over the limits of the schema", { ...base, limit: 10_001 }, "limit"],
  ])("%s — 400", async (_, definition, message) => {
    const res = await run(definition);
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().message).toContain(message);
  });

  test("values with SQL in them stay values", async () => {
    const r = await ok({
      ...base,
      filters: {
        field: "attr.outlet.chain",
        op: "in",
        value: ["'; DROP TABLE rpt.fact_visit; --"],
      },
    });
    expect(r.rows).toEqual([]);
    const still = await ok({ ...base, metrics: [{ field: "sys.visits" }] });
    expect(still.rows.length).toBeGreaterThan(0);
  });

  test("screen filters are checked like the definition", async () => {
    const [kpi] = views("plan-completion").slice(1);
    const res = await run(kpi, tokens.admin, { filters: { field: "sys.date" } });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("Screen filters");
  });

  test("truncated when there are more rows than the limit", async () => {
    const r = await ok({ ...base, limit: 1 });
    expect(r.rows).toHaveLength(1);
    expect(r.truncated).toBe(true);
  });
});

describe("the field catalog", () => {
  test("system fields, attributes and questions with labels, types and the currency", async () => {
    const res = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${P}/report-fields`,
      headers: { authorization: `Bearer ${tokens.supervisor}` },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.currency).toBe("PLN");
    const byId = new Map(body.fields.map((f: { id: string }) => [f.id, f]));
    expect(byId.get("sys.date")).toMatchObject({ dimension: true, metric: false, type: "date" });
    expect(byId.get("attr.outlet.chain")).toMatchObject({ label: "Chain", archived: false });
    expect(byId.get("attr.outlet.old")).toMatchObject({ label: "Old", archived: true });
    expect(byId.get("attr.product.rrp")).toMatchObject({ label: "RRP" });
    expect(byId.get("q.on_shelf")).toMatchObject({
      type: "boolean",
      per_product: true,
      dimension: true,
      aggs: ["count", "share_true", "share_false"],
    });
    expect(byId.get("q.shelf_price")).toMatchObject({ dimension: false, metric: true });
    const observer = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${P}/report-fields`,
      headers: { authorization: `Bearer ${tokens.observer}` },
    });
    // The observer: without the agency's task and sync fields (ADR-0074 п. 2); names not hidden.
    expect(observer.statusCode).toBe(200);
    const seen = new Set(observer.json().fields.map((f: { id: string }) => f.id));
    expect([...byId.keys()].filter((id) => !seen.has(id)).sort()).toEqual([
      "sys.last_sync_at",
      "sys.task_completion",
      "sys.tasks",
      "sys.tasks_cancelled",
      "sys.tasks_done",
      "sys.tasks_overdue",
    ]);
    expect(seen.has("sys.user")).toBe(true);
  });
});
