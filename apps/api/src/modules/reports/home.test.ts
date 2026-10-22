// The home page of a project (task 5.10, ADR-0073, S5-7): tiles of the month against the same days
// of the previous one, numbers equal to the reports they open, the charts and the rules of «Needs
// attention» (Г13) for the Project admin, a supervisor (S5-8) and the observer (ADR-0074).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { homePeriods, oosWeeks } from "./home.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** 12:00 in Warsaw: today of the project is 2026-10-15. */
const START = new Date("2026-10-15T10:00:00Z");

const W = USERS.fieldWorker.id;
const X = USERS.twoProjects.id;
const S = USERS.supervisor.id;
const N = USERS.noPassword.id;

const O1 = "0e000000-0000-4000-8000-000000000001";
const O2 = "0e000000-0000-4000-8000-000000000002";
const P1 = "0f000000-0000-4000-8000-000000000001";
const P2 = "0f000000-0000-4000-8000-000000000002";
const V = (n: number) => `1a000000-0000-4000-8000-00000000000${n}`;
const TASK = (n: number) => `1e000000-0000-4000-8000-00000000000${n}`;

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
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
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
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'North', 'Europe/Warsaw', true),
            ($1, $2, $4, 'O2', 'Shop Two', 'Biedronka', 'South', 'Europe/Warsaw', true)`,
    [T, P, O1, O2],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', true), ($1, $2, $4, 'P2', 'Water', true)`,
    [T, P, P1, P2],
  );

  // Visits: V1, V2 of W this month, V3 of X cancelled; V5 of X within the previous period, V6 of W
  // after it (Sep 20 > Sep 15).
  for (const [n, user, outlet, date, status] of [
    [1, W, O1, "2026-10-14", "completed"],
    [2, W, O2, "2026-10-15", "completed"],
    [3, X, O1, "2026-10-15", "cancelled"],
    [5, X, O2, "2026-09-10", "completed"],
    [6, W, O1, "2026-09-20", "completed"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, supervisor_id, outlet_id,
         config_version, template_key, status, cancel_reason_key, started_at, revision, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'merch_visit', $8, $9, $10, 1, $10)`,
      [
        T,
        P,
        V(n),
        date,
        user,
        user === W ? S : null,
        outlet,
        status,
        status === "cancelled" ? "closed" : null,
        `${date}T08:00:00Z`,
      ],
    );
  }

  // Plan: this month W done (14th) and missed (13th), N missed yesterday, X today (cancelled
  // visit — neither), S today; the previous period X done and missed.
  for (const [user, date, visitId, status] of [
    [W, "2026-10-14", V(1), "completed"],
    [W, "2026-10-13", null, null],
    [N, "2026-10-14", null, null],
    [X, "2026-10-15", V(3), "cancelled"],
    [S, "2026-10-15", null, null],
    [X, "2026-09-10", V(5), "completed"],
    [X, "2026-09-02", null, null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id, visit_id, visit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [T, P, randomUUID(), date, user, O1, visitId, status],
    );
  }

  // Availability of W: the week before (Oct 7) Cola always there, Water 2 of 5 missing; the last
  // week (Oct 14) Cola 3 of 5 missing (+60 pp), Water the same. September: 1 of 4 missing.
  const answers = async (date: string, product: string, values: boolean[]) => {
    for (const value of values) {
      await owner(
        `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, product_id,
           question_key, val_bool)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'on_shelf', $8)`,
        [T, P, randomUUID(), date, W, O1, product, value],
      );
    }
  };
  await answers("2026-10-07", P1, [true, true, true, true, true]);
  await answers("2026-10-07", P2, [false, false, true, true, true]);
  await answers("2026-10-14", P1, [false, false, false, true, true]);
  await answers("2026-10-14", P2, [false, false, true, true, true]);
  await answers("2026-09-05", P1, [false, true, true, true]);

  // Photos: three of W this month, one of X in the previous period.
  for (const [visitId, user, date] of [
    [V(1), W, "2026-10-14"],
    [V(1), W, "2026-10-14"],
    [V(2), W, "2026-10-15"],
    [V(5), X, "2026-09-10"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, source, taken_at, storage_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'shelf_photo_before', 'camera', $8, 'k')`,
      [T, P, randomUUID(), visitId, date, user, O1, `${date}T08:01:00Z`],
    );
  }

  // Tasks: T1 of W set by S and T2 of X set by the Project admin are overdue; T3 is not due, T4 done.
  for (const [n, author, assignee, outlet, due, status] of [
    [1, S, W, O1, "2026-10-10", "open"],
    [2, USERS.projectAdmin.id, X, O2, "2026-10-12", "open"],
    [3, S, W, O1, "2026-10-20", "open"],
    [4, S, X, O1, "2026-10-01", "done"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_task (tenant_id, project_id, task_id, author_id, assignee_id, outlet_id, created_at,
         created_date, due_date, status, photo_required)
       VALUES ($1, $2, $3, $4, $5, $6, '2026-10-01T08:00:00Z', '2026-10-01', $7, $8, false)`,
      [T, P, TASK(n), author, assignee, outlet, due, status],
    );
  }

  // W synced an hour and a half ago, X two days ago; S and N never.
  await owner(
    `INSERT INTO user_sync_state (tenant_id, project_id, user_id, last_pull_at)
     VALUES ($1, $2, $3, '2026-10-15T08:30:00Z'), ($1, $2, $4, '2026-10-13T08:00:00Z')`,
    [T, P, W, X],
  );
}

let h: Harness;
const tokens = { admin: "", supervisor: "", observer: "" };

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
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
});

afterAll(async () => {
  await h?.close();
});

type Home = {
  today: string;
  period: { from: string; to: string };
  previous_period: { from: string; to: string };
  tiles: {
    key: string;
    report_id: string | null;
    value: number | null;
    previous: number | null;
    state: string;
  }[];
  visits_by_day: { report_id: string; points: { date: string; value: number | null }[] };
  oos_by_week: {
    report_id: string;
    state: string;
    points: { date: string; value: number | null }[];
  };
  attention: {
    items: Record<string, unknown>[];
    oos_report_id: string;
    oos_period: { from: string; to: string };
    oos_state: string;
    activity_report_id: string;
  };
};

const get = (token: string, project = P) =>
  h.app.inject({
    method: "GET",
    url: `${ADMIN}/projects/${project}/home`,
    headers: { authorization: `Bearer ${token}` },
  });

async function home(token = tokens.admin): Promise<Home> {
  const res = await get(token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const tile = (h: Home, key: string) => h.tiles.find((t) => t.key === key);

/** View `view` of a stored report with the period of the screen. */
async function report(token: string, reportId: string, view: number, period: object) {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${P}/reports/${reportId}/run`,
    headers: { authorization: `Bearer ${token}` },
    payload: { view, period },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { columns: { field: string }[]; rows: unknown[][] };
}

const THIS_MONTH = { from: { relative: "this_month" }, to: { relative: "this_month" } };

describe("periods", () => {
  test("the month up to today against the same days of the previous one", () => {
    expect(homePeriods("2026-10-15")).toEqual({
      period: { from: "2026-10-01", to: "2026-10-15" },
      previousPeriod: { from: "2026-09-01", to: "2026-09-15" },
    });
    expect(homePeriods("2026-10-31").previousPeriod).toEqual({
      from: "2026-09-01",
      to: "2026-09-30",
    });
    expect(homePeriods("2026-03-30").previousPeriod).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    });
    expect(homePeriods("2027-01-05").previousPeriod).toEqual({
      from: "2026-12-01",
      to: "2026-12-05",
    });
  });

  test("OOS weeks are the last 7 days and the 7 before", () => {
    expect(oosWeeks("2026-10-15")).toEqual({
      last: { from: "2026-10-09", to: "2026-10-15" },
      previous: { from: "2026-10-02", to: "2026-10-08" },
    });
  });
});

describe("GET /projects/{id}/home", () => {
  test("tiles of the month and of the same days of September (S5-7)", async () => {
    const res = await home();
    expect(res.today).toBe("2026-10-15");
    expect(res.period).toEqual({ from: "2026-10-01", to: "2026-10-15" });
    expect(res.previous_period).toEqual({ from: "2026-09-01", to: "2026-09-15" });
    expect(res.tiles.map((t) => t.key)).toEqual(["plan_completion", "oos", "visits", "photos"]);
    for (const t of res.tiles) {
      expect(t.state).toBe("ok");
      expect(t.report_id).toMatch(/^[0-9a-f-]{36}$/);
    }
    // Plan: 1 done of 3 (W's 13th and N's 14th missed; today's are not counted yet).
    expect(tile(res, "plan_completion")?.value).toBeCloseTo(33.33, 1);
    expect(tile(res, "plan_completion")?.previous).toBe(50);
    // OOS: 7 of 20 this month, 1 of 4 in September.
    expect(tile(res, "oos")?.value).toBe(35);
    expect(tile(res, "oos")?.previous).toBe(25);
    // Visits: completed only; V6 (Sep 20) is after the previous period.
    expect(tile(res, "visits")).toMatchObject({ value: 2, previous: 1 });
    expect(tile(res, "photos")).toMatchObject({ value: 3, previous: 1 });
  });

  test("a tile equals the report it opens with the same period", async () => {
    const res = await home();
    const plan = await report(
      tokens.admin,
      tile(res, "plan_completion")?.report_id ?? "",
      1,
      THIS_MONTH,
    );
    expect(plan.rows[0]?.[0]).toBe(tile(res, "plan_completion")?.value);
    const activity = await report(
      tokens.admin,
      tile(res, "visits")?.report_id ?? "",
      0,
      THIS_MONTH,
    );
    const visits = activity.columns.findIndex((c) => c.field === "sys.visits");
    const sum = activity.rows.reduce((s, r) => s + Number(r[visits] ?? 0), 0);
    expect(sum).toBe(tile(res, "visits")?.value);
    // OOS: the KPI view of «Availability (OOS)».
    const oos = await report(tokens.admin, tile(res, "oos")?.report_id ?? "", 2, THIS_MONTH);
    expect(oos.rows[0]?.[0]).toBe(tile(res, "oos")?.value);
  });

  test("charts: visits of every day of 30 days, OOS by week (Monday)", async () => {
    const res = await home();
    const days = res.visits_by_day.points;
    expect(days).toHaveLength(30);
    expect(days[0]).toEqual({ date: "2026-09-16", value: 0 });
    expect(days.find((d) => d.date === "2026-09-20")?.value).toBe(1);
    expect(days.slice(-2)).toEqual([
      { date: "2026-10-14", value: 1 },
      { date: "2026-10-15", value: 1 },
    ]);
    expect(res.oos_by_week.state).toBe("ok");
    expect(res.oos_by_week.points).toEqual([
      { date: "2026-10-05", value: 20 },
      { date: "2026-10-12", value: 50 },
    ]);
    expect(res.oos_by_week.report_id).toBe(tile(res, "oos")?.report_id);
  });

  test("needs attention: no sync for 24 h with a plan, overdue tasks, OOS growth (Г13)", async () => {
    const res = await home();
    expect(res.attention.items).toEqual([
      // Never synchronised first, then by name; W synced recently, X two days ago.
      { kind: "no_sync", user_id: S, name: "name-4", last_sync_at: null },
      { kind: "no_sync", user_id: N, name: "name-7", last_sync_at: null },
      { kind: "no_sync", user_id: X, name: "name-6", last_sync_at: "2026-10-13T08:00:00.000Z" },
      {
        kind: "task_overdue",
        task_id: TASK(1),
        assignee_id: W,
        assignee_name: "name-5",
        outlet_id: O1,
        outlet_name: "Shop One",
        due_date: "2026-10-10",
      },
      {
        kind: "task_overdue",
        task_id: TASK(2),
        assignee_id: X,
        assignee_name: "name-6",
        outlet_id: O2,
        outlet_name: "Shop Two",
        due_date: "2026-10-12",
      },
      // Water did not grow; Cola went 0 → 60.
      { kind: "oos_growth", product_id: P1, name: "Cola", share: 60, previous: 0 },
    ]);
    expect(res.attention.oos_period).toEqual({ from: "2026-10-09", to: "2026-10-15" });
    expect(res.attention.oos_state).toBe("ok");
    expect(res.attention.oos_report_id).toBe(tile(res, "oos")?.report_id);
    expect(res.attention.activity_report_id).toBe(tile(res, "visits")?.report_id);
  });

  test("a supervisor sees only their subtree (S5-8)", async () => {
    const res = await home(tokens.supervisor);
    // W's plan: 1 of 2; nothing of the team in September.
    expect(tile(res, "plan_completion")).toMatchObject({ value: 50, previous: null });
    expect(tile(res, "visits")).toMatchObject({ value: 2, previous: 0 });
    expect(tile(res, "photos")).toMatchObject({ value: 3, previous: 0 });
    expect(
      res.attention.items.map((i) => [i.kind, i.user_id ?? i.task_id ?? i.product_id]),
    ).toEqual([
      ["no_sync", S],
      ["task_overdue", TASK(1)],
      ["oos_growth", P1],
    ]);
  });

  test("the observer: the numbers of the Project admin, only OOS rows, no link to «Team activity» (ADR-0074)", async () => {
    const admin = await home();
    const res = await home(tokens.observer);
    expect(res.tiles.map((t) => [t.key, t.value, t.previous])).toEqual(
      admin.tiles.map((t) => [t.key, t.value, t.previous]),
    );
    expect(res.visits_by_day.points).toEqual(admin.visits_by_day.points);
    expect(res.oos_by_week.points).toEqual(admin.oos_by_week.points);
    // «Team activity» is not for the client: its tile and chart open nothing.
    expect(tile(res, "visits")?.report_id).toBeNull();
    expect(res.visits_by_day.report_id).toBeNull();
    expect(res.attention.activity_report_id).toBeNull();
    expect(tile(res, "plan_completion")?.report_id).toBe(tile(admin, "plan_completion")?.report_id);
    expect(res.attention.oos_report_id).toBe(admin.attention.oos_report_id);
    expect(res.attention.items).toEqual([
      { kind: "oos_growth", product_id: P1, name: "Cola", share: 60, previous: 0 },
    ]);
  });

  test("a project not theirs — 404", async () => {
    expect((await get(tokens.observer, IDS.otherProject)).statusCode).toBe(404);
    expect((await get(tokens.admin, IDS.otherProject)).statusCode).toBe(404);
    expect((await get(tokens.admin, randomUUID())).statusCode).toBe(404);
  });

  test("without the availability question: OOS is «not configured», no OOS rows", async () => {
    const res = await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/report-settings`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: { availability: null },
    });
    expect(res.statusCode, res.body).toBe(200);
    const after = await home();
    expect(tile(after, "oos")).toMatchObject({
      value: null,
      previous: null,
      state: "not_configured",
    });
    expect(after.oos_by_week).toMatchObject({ points: [], state: "not_configured" });
    expect(after.attention.items.some((i) => i.kind === "oos_growth")).toBe(false);
    expect(after.attention.oos_state).toBe("not_configured");
    expect(tile(after, "visits")?.state).toBe("ok");
  });
});
