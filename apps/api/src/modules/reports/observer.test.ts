// The client observer in the admin app (task 5.11, ADR-0074): every admin route refused unless
// opened to them, the reports for the client over their own data only and RLS under their session
// (S5-1), and «Hide staff names from the client» in reports, photos and visits (S5-9).
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAppDatabase, sql } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { generateOpenApi } from "../../openapi.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** 12:00 in Warsaw: today of the project is 2026-10-15. */
const START = new Date("2026-10-15T10:00:00Z");

const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;
const O1 = "0e000000-0000-4000-8000-000000000001";
const P1 = "0f000000-0000-4000-8000-000000000001";
const V1 = "1a000000-0000-4000-8000-000000000001";

/** Another client with its own observer, report and marts. */
const B = {
  tenant: "0d000000-0000-4000-8000-000000000001",
  project: "0d000000-0000-4000-8000-000000000002",
  observer: { id: "0d000000-0000-4000-8000-000000000003", email: "observer-b@example.test" },
  report: "0d000000-0000-4000-8000-000000000004",
  visit: "0d000000-0000-4000-8000-000000000005",
};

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
  for (const [user, role, supervisor, name] of [
    [W, "field_worker", S, "Anna Field"],
    [S, "supervisor", null, "Sam Super"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [T, P, user, name, role, supervisor],
    );
  }
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'North', 'Europe/Warsaw', true)`,
    [T, P, O1],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', true)`,
    [T, P, P1],
  );
  await owner(
    `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, supervisor_id, outlet_id,
       config_version, template_key, status, started_at, revision, received_at)
     VALUES ($1, $2, $3, '2026-10-14', $4, $5, $6, 1, 'merch_visit', 'completed', '2026-10-14T08:00:00Z', 1,
       '2026-10-14T08:00:00Z')`,
    [T, P, V1, W, S, O1],
  );
  for (const [date, visitId] of [
    ["2026-10-14", V1],
    ["2026-10-13", null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id, visit_id, visit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [T, P, randomUUID(), date, W, O1, visitId, visitId === null ? null : "completed"],
    );
  }
  await owner(
    `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, product_id,
       question_key, val_bool)
     VALUES ($1, $2, $3, '2026-10-14', $4, $5, $6, 'on_shelf', false)`,
    [T, P, V1, W, O1, P1],
  );
  await owner(
    `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
       question_key, source, taken_at, storage_key)
     VALUES ($1, $2, $3, $4, '2026-10-14', $5, $6, 'shelf_photo_before', 'camera', '2026-10-14T08:01:00Z', 'k')`,
    [T, P, randomUUID(), V1, W, O1],
  );

  // Client B: its observer, a standard report and a visit in the marts.
  await owner("INSERT INTO tenant (id, name) VALUES ($1, 'Other Client')", [B.tenant]);
  await owner(
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'B Merch', 'Europe/Warsaw')`,
    [B.project, B.tenant],
  );
  await owner(
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B observer', password_hash FROM "user" WHERE id = $3`,
    [B.observer.id, B.observer.email, USERS.projectAdmin.id],
  );
  await owner(
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'observer')`,
    [B.tenant, B.project, B.observer.id],
  );
  await owner(
    `INSERT INTO report (id, tenant_id, project_id, template_key, views) VALUES ($1, $2, $3, 'photos', $4::jsonb)`,
    [
      B.report,
      B.tenant,
      B.project,
      JSON.stringify([{ schema_version: 1, title: "Photo report", view: "photos" }]),
    ],
  );
  await owner(
    `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id, config_version,
       template_key, status, started_at, revision, received_at)
     VALUES ($1, $2, $3, '2026-10-14', $4, $5, 1, 'merch_visit', 'completed', now(), 1, now())`,
    [B.tenant, B.project, B.visit, B.observer.id, randomUUID()],
  );
}

let h: Harness;
const tokens = { admin: "", supervisor: "", observer: "", observerB: "" };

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
  tokens.observerB = await adminToken(B.observer.email);
});

afterAll(async () => {
  await h?.close();
});

const call = (
  method: string,
  url: string,
  token = tokens.observer,
  payload?: object,
  q?: Record<string, string>,
) =>
  h.app.inject({
    method: method as "GET",
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
    ...(q === undefined ? {} : { query: q }),
  });

type Entry = { id: string; template_key: string; views: Record<string, unknown>[] };

async function reports(token = tokens.observer): Promise<Entry[]> {
  const res = await call("GET", `/projects/${P}/reports`, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const byKey = async (key: string, token = tokens.observer) => {
  const found = (await reports(token)).find((e) => e.template_key === key);
  if (found === undefined) throw new Error(`no ${key}`);
  return found;
};

const LAST_WEEK = { from: "2026-10-09", to: "2026-10-15" };

async function runView(reportId: string, view: number, token = tokens.observer, body = {}) {
  return call("POST", `/projects/${P}/reports/${reportId}/run`, token, {
    view,
    period: LAST_WEEK,
    ...body,
  });
}

const hide = async (on: boolean) => {
  const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
    hide_staff_names: on,
  });
  expect(res.statusCode, res.body).toBe(200);
};

describe("every admin route refuses the observer unless ADR-0074 opens it", () => {
  /** Opened to the observer (ADR-0074 п. 1): method and path of the OpenAPI document. */
  const OPEN = new Set([
    "get /api/admin/v1/tenants/{tenantId}/projects",
    "get /api/admin/v1/projects/{projectId}",
    "get /api/admin/v1/projects/{projectId}/report-fields",
    "get /api/admin/v1/projects/{projectId}/reports",
    "post /api/admin/v1/projects/{projectId}/reports/{reportId}/run",
    "post /api/admin/v1/projects/{projectId}/report-runs",
    "get /api/admin/v1/projects/{projectId}/home",
    "get /api/admin/v1/projects/{projectId}/photo-report",
    "get /api/admin/v1/projects/{projectId}/visits",
    "get /api/admin/v1/projects/{projectId}/visits/{visitId}",
    "get /api/admin/v1/projects/{projectId}/visit-authors",
    // Orders of the project, read only (task O.10, RFC-7 «Админка», ADR-0136); their Excel is
    // `POST …/exports` below.
    "get /api/admin/v1/projects/{projectId}/orders",
    "get /api/admin/v1/projects/{projectId}/orders/{orderId}",
    // Exports of what they see (task 5.9, ADR-0076; slice-5 5.11: «выгрузки»).
    "post /api/admin/v1/projects/{projectId}/exports",
    "get /api/admin/v1/projects/{projectId}/exports",
    "get /api/admin/v1/projects/{projectId}/exports/{exportId}",
    "post /api/admin/v1/projects/{projectId}/exports/{exportId}/download",
    // History of app versions, read by every admin role (task 7.6, ADR-0069 п. 13).
    "get /api/admin/v1/app-releases",
    // The help assistant, for every admin role (ADR-0122, owner's decision 2026-10-20): it reads
    // the help alone, no data of the project.
    "get /api/admin/v1/assistant",
    "post /api/admin/v1/assistant/answer",
    "post /api/admin/v1/assistant/feedback",
  ]);
  /** Not about projects: signing in and out. */
  const ACCOUNT = /^\/api\/admin\/v1\/auth\//;

  async function routes(): Promise<{ method: string; path: string }[]> {
    const yaml = await generateOpenApi("admin");
    const paths = yaml.slice(yaml.indexOf("\npaths:\n"));
    const out: { method: string; path: string }[] = [];
    let path = "";
    for (const line of paths.split("\n")) {
      const p = /^ {2}(\/\S+):$/.exec(line);
      if (p?.[1]) path = p[1];
      const m = /^ {4}(get|post|put|patch|delete):$/.exec(line);
      if (m?.[1] && path) out.push({ method: m[1], path });
    }
    return out;
  }

  /** Query parameters a read requires: the plan of a day, the terms of a retention preview. */
  const READ_QUERY: Record<string, Record<string, string>> = {
    "/api/admin/v1/projects/{projectId}/plan": { date: "2026-10-15" },
    "/api/admin/v1/projects/{projectId}/photo-retention/preview": { months: "6" },
    "/api/admin/v1/projects/{projectId}/location-points": {
      user_id: USERS.fieldWorker.id,
      date: "2026-10-15",
    },
    "/api/admin/v1/projects/{projectId}/messenger-settings/preview": {
      retention_months: "12",
      media_retention_months: "3",
    },
  };

  const concrete = (path: string) =>
    path
      .replace("{projectId}", P)
      .replace("{tenantId}", T)
      .replace("{version}", "1")
      .replace("{directory}", "prices")
      .replace(/\{[^}]+\}/g, () => randomUUID());

  test("403 on everything else, whatever the body; the opened ones answer", async () => {
    const all = await routes();
    expect(all.length).toBeGreaterThan(50);
    for (const key of OPEN) {
      expect(all.map((r) => `${r.method} ${r.path}`)).toContain(key);
    }
    const refused: string[] = [];
    for (const { method, path } of all) {
      if (ACCOUNT.test(path) || OPEN.has(`${method} ${path}`)) continue;
      const read = method === "get";
      const res = await h.app.inject({
        method: method.toUpperCase() as "GET",
        url: concrete(path),
        headers: { authorization: `Bearer ${tokens.observer}` },
        ...(read ? { query: READ_QUERY[path] ?? {} } : method === "delete" ? {} : { payload: {} }),
      });
      // An empty body of a write is refused before any rights (its own tests cover them); never
      // data. A read must be refused by the rights themselves.
      const validation = !read && res.statusCode === 400 && /^body/.test(res.json().message ?? "");
      if (res.statusCode !== 403 && !validation)
        refused.push(`${method} ${path}: ${res.statusCode}`);
    }
    expect(refused).toEqual([]);
  });

  test("the opened ones answer the observer", async () => {
    const reportId = (await byKey("plan_completion")).id;
    for (const [method, path, payload] of [
      ["GET", `/tenants/${T}/projects`],
      ["GET", `/projects/${P}`],
      ["GET", `/projects/${P}/report-fields`],
      ["GET", `/projects/${P}/reports`],
      ["POST", `/projects/${P}/reports/${reportId}/run`, { view: 1 }],
      [
        "POST",
        `/projects/${P}/report-runs`,
        {
          definition: {
            schema_version: 1,
            title: "V",
            view: "kpi",
            metrics: [{ field: "sys.visits" }],
          },
        },
      ],
      ["GET", `/projects/${P}/home`],
      ["GET", `/projects/${P}/photo-report?from=2026-10-01&to=2026-10-15`],
      ["GET", `/projects/${P}/visits`],
      ["GET", `/projects/${P}/visit-authors`],
      ["GET", `/projects/${P}/exports`],
      ["GET", "/app-releases"],
      ["GET", `/assistant?project_id=${P}`],
    ] as const) {
      const res = await call(method, path, tokens.observer, payload);
      expect(res.statusCode, `${method} ${path}: ${res.body}`).toBe(200);
    }
  });
});

describe("S5-1: the client sees their reports and only their data", () => {
  test("«Reports» — the six for the client, each with the data of this project", async () => {
    const list = await reports();
    expect(list.map((e) => e.template_key)).toEqual([
      "plan_completion",
      "availability",
      "prices",
      "promo",
      "photos",
      "answers",
    ]);
    const plan = await runView((await byKey("plan_completion")).id, 1);
    expect(plan.statusCode, plan.body).toBe(200);
    // 1 of 2 planned visits done.
    expect(plan.json().rows).toEqual([[50]]);
    const oos = await runView((await byKey("availability")).id, 2);
    expect(oos.json().rows).toEqual([[100]]);
  });

  test("a report not for the client by its id — 403; tasks and sync fields are not in reach", async () => {
    const activity = (await reports(tokens.admin)).find((e) => e.template_key === "team_activity");
    expect((await runView(activity?.id ?? "", 0)).statusCode).toBe(403);
    const tasks = await call("POST", `/projects/${P}/report-runs`, tokens.observer, {
      definition: {
        schema_version: 1,
        title: "Tasks",
        view: "kpi",
        metrics: [{ field: "sys.tasks" }],
      },
    });
    expect(tasks.statusCode).toBe(400);
  });

  test("a report or a visit of another client — 404", async () => {
    expect((await runView(B.report, 0)).statusCode).toBe(404);
    expect(
      (
        await call("POST", `/projects/${B.project}/reports/${B.report}/run`, tokens.observer, {
          view: 0,
        })
      ).statusCode,
    ).toBe(404);
    expect((await call("GET", `/projects/${B.project}/home`)).statusCode).toBe(404);
    expect((await call("GET", `/projects/${P}/visits/${B.visit}`)).statusCode).toBe(404);
    expect((await call("GET", `/projects/${B.project}/visits/${B.visit}`)).statusCode).toBe(404);
    // And the other way round.
    expect((await call("GET", `/projects/${P}/reports`, tokens.observerB)).statusCode).toBe(404);
    expect((await call("GET", `/projects/${B.project}/reports`, tokens.observerB)).statusCode).toBe(
      200,
    );
  });

  test("SQL under the observer's session returns no marts of the other client", async () => {
    const app = createAppDatabase(h.db.appUrl);
    try {
      const count = (projectId: string, table: string) =>
        app.withContext({ tenantId: T, projectId, userId: USERS.observer.id }, async (tx) => {
          const res = await tx.execute<{ n: number }>(
            sql.raw(`SELECT count(*)::int AS n FROM rpt.${table}`),
          );
          return res.rows[0]?.n;
        });
      // No WHERE: the observer's own session counts one visit though client B has one too — RLS
      // keeps B's rows out. Then B's project put into the observer's tenant: nothing either.
      expect(await count(P, "fact_visit")).toBe(1);
      for (const table of ["fact_visit", "fact_answer", "fact_photo", "dim_user"]) {
        expect(await count(B.project, table)).toBe(0);
      }
      const reportsOfB = await app.withContext(
        { tenantId: T, projectId: B.project, userId: USERS.observer.id },
        async (tx) => (await tx.execute(sql`SELECT id FROM report`)).rows,
      );
      expect(reportsOfB).toEqual([]);
    } finally {
      await app.close();
    }
  });
});

describe("S5-9: staff names hidden from the client", () => {
  test("off: the observer sees «Plan completion» by staff with names", async () => {
    const plan = await byKey("plan_completion");
    expect(plan.views[0]?.rows).toEqual(["sys.user"]);
    const res = await runView(plan.id, 0);
    expect(res.json().columns[0].field).toBe("sys.user");
    expect(res.json().labels[W]).toBe("Anna Field");
  });

  test("on: no staff fields in reports, filters or the catalog; the Project admin as before", async () => {
    await hide(true);
    try {
      const plan = await byKey("plan_completion");
      // The pivot by staff and day becomes one by day (ADR-0074 п. 3).
      expect(plan.views[0]).toMatchObject({
        view: "pivot",
        rows: [{ field: "sys.date", grain: "day" }],
      });
      expect(plan.views[0]).not.toHaveProperty("columns");
      expect(plan.views[0]).not.toHaveProperty("sort");
      expect(JSON.stringify(await reports())).not.toContain("sys.user");
      const res = await runView(plan.id, 0);
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().columns.map((c: { field: string }) => c.field)).not.toContain("sys.user");
      expect(res.body).not.toContain("Anna Field");
      expect(res.json().rows).toEqual([
        ["2026-10-13", 1, 0, 1, 0, 0],
        ["2026-10-14", 1, 1, 0, 100, 0],
      ]);
      // A filter of the screen or a definition by a person — 400.
      const byUser = await runView(plan.id, 1, tokens.observer, {
        filters: { field: "sys.user", op: "eq", value: W },
      });
      expect(byUser.statusCode).toBe(400);
      const supervisor = await call("POST", `/projects/${P}/report-runs`, tokens.observer, {
        definition: { schema_version: 1, title: "S", view: "table", rows: ["sys.supervisor"] },
      });
      expect(supervisor.statusCode).toBe(400);
      const fields = await call("GET", `/projects/${P}/report-fields`);
      const ids = fields.json().fields.map((f: { id: string }) => f.id);
      expect(ids).not.toContain("sys.user");
      expect(ids).not.toContain("sys.supervisor");
      // The Project admin and the supervisor: as before.
      const admin = await byKey("plan_completion", tokens.admin);
      expect(admin.views[0]?.rows).toEqual(["sys.user"]);
      const adminRun = await runView(admin.id, 0, tokens.admin);
      expect(adminRun.json().labels[W]).toBe("Anna Field");
      const supRun = await runView(admin.id, 0, tokens.supervisor);
      expect(supRun.json().labels[W]).toBe("Anna Field");
    } finally {
      await hide(false);
    }
  });

  test("on: photos and visits name «Staff member»; the home page has no names", async () => {
    await hide(true);
    try {
      const feed = await call("GET", `/projects/${P}/photo-report`, tokens.observer, undefined, {
        from: "2026-10-01",
        to: "2026-10-15",
      });
      expect(feed.statusCode, feed.body).toBe(200);
      expect(feed.json().visits[0].user).toEqual({ id: W, name: "Staff member" });
      expect(feed.body).not.toContain("Anna Field");
      const byUser = await call("GET", `/projects/${P}/photo-report`, tokens.observer, undefined, {
        from: "2026-10-01",
        to: "2026-10-15",
        user_id: W,
      });
      expect(byUser.statusCode).toBe(400);
      const adminFeed = await call("GET", `/projects/${P}/photo-report`, tokens.admin, undefined, {
        from: "2026-10-01",
        to: "2026-10-15",
      });
      expect(adminFeed.json().visits[0].user.name).toBe("Anna Field");
      const home = await call("GET", `/projects/${P}/home`);
      expect(home.statusCode, home.body).toBe(200);
      expect(home.body).not.toContain("Anna Field");
      expect((await call("GET", `/projects/${P}/visit-authors`)).statusCode).toBe(403);
      expect((await call("GET", `/projects/${P}`)).json().hide_staff_names).toBe(true);
    } finally {
      await hide(false);
    }
  });
});
