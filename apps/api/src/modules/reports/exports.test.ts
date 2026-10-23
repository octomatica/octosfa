// Exports (task 5.9, S5-6, ADR-0076): creating an Excel export of a report and a ZIP of photos,
// the stored query the worker runs, rights, «only own and only 7 days», another user's, project's
// or client's export — 404, the download link of 24 hours.
import { randomUUID } from "node:crypto";
import type { ReportExportJob } from "@sfa/db";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import { attachmentDisposition, type DownloadOptions, type PhotoStorage } from "../visits/index.ts";
import { conditionText, filterIds, filterLines, safeFileName, sheetNames } from "./export-text.ts";
import { EXPORT_LINK_SECONDS, EXPORT_MAX_ACTIVE, ZIP_MAX_PHOTOS } from "./exports.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;
const O1 = "0e000000-0000-4000-8000-000000000001";
const V1 = "1a000000-0000-4000-8000-000000000001";
const NOW = new Date("2026-10-15T10:00:00Z");

/** Links are signed locally; a fake keeps them readable and records the options. */
const signed: { key: string; options: DownloadOptions | undefined }[] = [];
const storage: PhotoStorage = {
  uploadUrl: async () => {
    throw new Error("not used");
  },
  putObject: async () => {},
  objectSize: async () => undefined,
  deleteObject: async () => {},
  downloadUrl: async (key, now, options) => {
    signed.push({ key, options });
    return {
      url: `https://files.test/${key}`,
      expiresAt: new Date(now.getTime() + (options?.ttlSeconds ?? 900) * 1000),
    };
  },
};

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
  await owner(
    `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role)
     VALUES ($1, $2, $3, 'Anna', 'field_worker')`,
    [T, P, W],
  );
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, timezone, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'Europe/Warsaw', true)`,
    [T, P, O1],
  );
  await owner(
    `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
       config_version, template_key, status, started_at, finished_at, revision, received_at)
     VALUES ($1, $2, $3, '2026-10-14', $4, $5, 1, 'merch_visit', 'completed', $6, $6, 1, $6)`,
    [T, P, V1, W, O1, "2026-10-14T07:00:00Z"],
  );
  for (const [date, visit] of [
    ["2026-10-13", null],
    ["2026-10-14", V1],
  ] as const) {
    await owner(
      `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id, visit_id, visit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [T, P, randomUUID(), date, W, O1, visit, visit ? "completed" : null],
    );
  }
  for (const [n, question] of [
    [1, "shelf_photo"],
    [2, "shelf_photo"],
    [3, null],
  ] as const) {
    const photo = `2a000000-0000-4000-8000-00000000000${n}`;
    await owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, task_id, source, taken_at, storage_key, uploaded_at)
       VALUES ($1, $2, $3, $4, '2026-10-14', $5, $6, $7, $8, 'camera', $9, $10, $9)`,
      [
        T,
        P,
        photo,
        V1,
        W,
        O1,
        question,
        question === null ? randomUUID() : null,
        `2026-10-14T07:0${n}:00Z`,
        `${P}/2026/10/${V1}/${photo}.jpg`,
      ],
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

interface Reply {
  statusCode: number;
  body: string;
  // biome-ignore lint/suspicious/noExplicitAny: response bodies of the tests
  json(): any;
}

const call = (
  method: "GET" | "POST" | "PATCH",
  url: string,
  token: string,
  payload?: object,
): Promise<Reply> =>
  h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });

let planReport = "";

beforeAll(async () => {
  h = await harness(undefined, { seed, storage, start: NOW });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
  const list = await call("GET", `/projects/${P}/reports`, tokens.admin);
  expect(list.statusCode, list.body).toBe(200);
  planReport = (list.json() as { id: string; template_key: string }[]).find(
    (r) => r.template_key === "plan_completion",
  )?.id as string;
});

afterAll(async () => {
  await h?.close();
});

const owner = <R extends pg.QueryResultRow = pg.QueryResultRow>(
  text: string,
  params: unknown[] = [],
) => query<R>(h.db.ownerUrl, text, params);

const jobOf = async (id: string) =>
  (await owner<{ job: ReportExportJob }>("SELECT job FROM report_export WHERE id = $1", [id]))[0]
    ?.job as ReportExportJob;

/** Runs a stored query as sfa_app with the context of the project, as the worker does. */
async function runAsWorker(query: {
  text: string;
  params: unknown[];
}): Promise<Record<string, unknown>[]> {
  const client = new pg.Client({ connectionString: h.db.appUrl });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [T]);
    await client.query("SELECT set_config('app.project_id', $1, true)", [P]);
    const rows = (await client.query(query.text, query.params)).rows;
    await client.query("ROLLBACK");
    return rows;
  } finally {
    await client.end();
  }
}

const excel = (token = tokens.admin, extra: Record<string, unknown> = {}) =>
  call("POST", `/projects/${P}/exports`, token, {
    kind: "excel",
    report_id: planReport,
    period: { from: "2026-10-01", to: "2026-10-15" },
    filters: { field: "sys.user", op: "in", value: [W] },
    ...extra,
  });

// No worker runs here: exports stay queued. Each test starts with none in preparation, so that the
// limit of active exports of a user (EXPORT_MAX_ACTIVE) does not carry over between tests.
beforeEach(async () => {
  await owner(
    "UPDATE report_export SET status = 'failed', error = 'failed' WHERE status IN ('queued', 'running')",
  );
});

describe("an Excel export", () => {
  test("is queued with the compiled query, its columns and the sheet «Parameters»", async () => {
    const res = await excel();
    expect(res.statusCode, res.body).toBe(202);
    const body = res.json();
    expect(body).toMatchObject({
      kind: "excel",
      status: "queued",
      title: "Plan completion 2026-10-15",
      file_name: "Plan completion 2026-10-15.xlsx",
      done: 0,
      total: null,
      progress: null,
      error: null,
      downloaded: false,
      created_at: "2026-10-15T10:00:00.000Z",
      expires_at: "2026-10-22T10:00:00.000Z",
    });
    const job = await jobOf(body.id);
    if (job.kind !== "excel") throw new Error("not excel");
    expect(job.maxRows).toBe(1_000_000);
    expect(job.timezone).toBe("Europe/Warsaw");
    // Every view, a sheet each, in the order of the screen: KPI, the main view, the other table.
    expect(job.sheets.map((sheet) => sheet.name)).toEqual([
      "Plan completion",
      "Plan and fact by staff and day",
      "Cancelled visits by reason",
    ]);
    const main = job.sheets[1];
    if (main === undefined) throw new Error("no main sheet");
    // Values are parameters, never in the text; each view asks for one row over the limit.
    for (const sheet of job.sheets) expect(sheet.query.text).not.toContain(W);
    expect(main.query.params).toContain(1_000_001);
    expect(main.columns.map((c) => [c.field, c.type])).toEqual([
      ["sys.user", "user"],
      ["sys.date", "date"],
      ["sys.planned_visits", "integer"],
      ["sys.plan_done_visits", "integer"],
      ["sys.plan_missed_visits", "integer"],
      ["sys.plan_completion", "percent"],
      ["sys.cancelled_visits", "integer"],
    ]);
    expect(main.labelled).toEqual([0]);
    expect(job.parameters).toEqual([
      ["Report", "Plan completion"],
      ["Sheet", "Plan completion"],
      ["Sheet", "Plan and fact by staff and day"],
      ["Sheet", "Cancelled visits by reason"],
      ["Period", "2026-10-01 – 2026-10-15"],
      ["Filter", "Staff in Anna"],
      ["Time zone", "Europe/Warsaw"],
      ["Exported by", "projectAdmin"],
      ["Exported at", "2026-10-15 12:00"],
    ]);
    // The worker runs the stored text as sfa_app with the project context.
    const rows = await runAsWorker(main.query);
    expect(rows.map((r) => [r.c0, r.l0, r.c1, r.c2])).toEqual([
      [W, "Anna", "2026-10-13", 1],
      [W, "Anna", "2026-10-14", 1],
    ]);
  });

  test("ordered in Russian: titles, columns and «Parameters» in Russian, the language kept (R-4)", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/exports`,
      headers: { authorization: `Bearer ${tokens.admin}`, "accept-language": "ru-RU,ru;q=0.9" },
      payload: {
        kind: "excel",
        report_id: planReport,
        period: { from: "2026-10-01", to: "2026-10-15" },
        filters: { field: "sys.user", op: "in", value: [W] },
      },
    });
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json()).toMatchObject({
      title: "Выполнение плана 2026-10-15",
      file_name: "Выполнение плана 2026-10-15.xlsx",
    });
    const id = res.json().id as string;
    const [row] = await owner<{ locale: string }>(
      "SELECT locale FROM report_export WHERE id = $1",
      [id],
    );
    expect(row?.locale).toBe("ru");
    const job = await jobOf(id);
    if (job.kind !== "excel") throw new Error("not excel");
    expect(job.sheets.map((sheet) => sheet.name)).toEqual([
      "Выполнение плана",
      "План и факт сотрудников по дням",
      "Отменённые визиты по причинам",
    ]);
    expect(job.sheets[1]?.columns.map((c) => c.label)).toEqual([
      "Сотрудник",
      "Дата",
      "План",
      "Выполнено",
      "Пропущено",
      "Выполнение плана, %",
      "Отменено",
    ]);
    expect(job.parameters).toEqual([
      ["Отчёт", "Выполнение плана"],
      ["Лист", "Выполнение плана"],
      ["Лист", "План и факт сотрудников по дням"],
      ["Лист", "Отменённые визиты по причинам"],
      ["Период", "2026-10-01 – 2026-10-15"],
      ["Фильтр", "Сотрудник из Anna"],
      ["Часовой пояс", "Europe/Warsaw"],
      ["Выгрузил", "projectAdmin"],
      ["Выгружено", "2026-10-15 12:00"],
    ]);
    // An export ordered in English stays English, whoever reads the list later.
    const english = await excel();
    const [before] = await owner<{ locale: string }>(
      "SELECT locale FROM report_export WHERE id = $1",
      [english.json().id],
    );
    expect(before?.locale).toBe("en");
    const listed = await h.app.inject({
      url: `${ADMIN}/projects/${P}/exports`,
      headers: { authorization: `Bearer ${tokens.admin}`, "accept-language": "ru" },
    });
    expect(listed.json().map((e: { title: string }) => e.title)).toContain(
      "Plan completion 2026-10-15",
    );
  });

  test("a view the request names is refused: every view is exported", async () => {
    expect((await excel(tokens.admin, { view: 1 })).statusCode).toBe(400);
  });

  test(`at most ${EXPORT_MAX_ACTIVE} exports of a user in preparation; another is 429`, async () => {
    for (let i = 0; i < EXPORT_MAX_ACTIVE; i++) expect((await excel()).statusCode).toBe(202);
    const refused = await excel();
    expect(refused.statusCode).toBe(429);
    expect(refused.json()).toMatchObject({ code: "export_too_many_active" });
    // Another user is not held back; a finished export frees a place.
    expect((await excel(tokens.supervisor, { filters: undefined })).statusCode).toBe(202);
    await owner(
      `UPDATE report_export SET status = 'done', storage_key = 'exports/x.xlsx', size_bytes = 1
        WHERE id = (SELECT id FROM report_export WHERE status = 'queued' AND created_by = $1 LIMIT 1)`,
      [USERS.projectAdmin.id],
    );
    expect((await excel()).statusCode).toBe(202);
  });

  test("a supervisor's export keeps their subtree", async () => {
    const all = await excel(tokens.admin, { filters: undefined });
    const params = async (id: string) => {
      const job = await jobOf(id);
      return job.kind === "excel" ? job.sheets.flatMap((sheet) => sheet.query.params) : [];
    };
    expect(await params(all.json().id)).not.toContain(W);
    const res = await excel(tokens.supervisor, { filters: undefined });
    expect(res.statusCode, res.body).toBe(202);
    expect(await params(res.json().id)).toContain(W);
  });

  test("refusals: unknown report 404, bad filter 400, not configured 409", async () => {
    const unknown = await excel(tokens.admin, { report_id: randomUUID() });
    expect(unknown.statusCode).toBe(404);
    const bad = await excel(tokens.admin, { filters: { field: "sys.nope", op: "eq", value: 1 } });
    expect(bad.statusCode).toBe(400);
    const list = await call("GET", `/projects/${P}/reports`, tokens.admin);
    const prices = (list.json() as { id: string; template_key: string }[]).find(
      (r) => r.template_key === "prices",
    )?.id;
    // The photo report has no table: nothing for Excel (its photos go to a ZIP).
    const photos = (list.json() as { id: string; template_key: string }[]).find(
      (r) => r.template_key === "photos",
    )?.id;
    const feed = await excel(tokens.admin, { report_id: photos, filters: undefined });
    expect(feed.statusCode, feed.body).toBe(400);
    expect(feed.json().message).toMatch(/no view to export/);
    const notConfigured = await excel(tokens.admin, { report_id: prices });
    expect(notConfigured.statusCode).toBe(409);
    expect(notConfigured.json().code).toBe("report_not_configured");
  });
});

describe("a ZIP of photos", () => {
  const zip = (extra: Record<string, unknown> = {}, token = tokens.admin) =>
    call("POST", `/projects/${P}/exports`, token, {
      kind: "zip",
      from: "2026-10-01",
      to: "2026-10-15",
      ...extra,
    });

  test("counts the photos of the filters and stores what to pack, in order", async () => {
    const res = await zip({ chain: "Zabka" });
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json()).toMatchObject({
      kind: "zip",
      title: "Photos 2026-10-01–2026-10-15",
      file_name: "Photos 2026-10-01–2026-10-15.zip",
      total: 3,
      progress: 0,
    });
    const job = await jobOf(res.json().id);
    if (job.kind !== "zip") throw new Error("not zip");
    expect(job.maxPhotos).toBe(ZIP_MAX_PHOTOS);
    const rows = await runAsWorker(job.query);
    expect(rows.map((r) => [r.visit_date, r.outlet_name, r.question_key])).toEqual([
      ["2026-10-14", "Shop One", "shelf_photo"],
      ["2026-10-14", "Shop One", "shelf_photo"],
      ["2026-10-14", "Shop One", "task"],
    ]);
  });

  test("none or more than 2000 photos — 422; dates out of order — 400", async () => {
    const none = await zip({ question_key: "nothing" });
    expect(none.statusCode).toBe(422);
    expect(none.json().code).toBe("export_no_photos");
    expect((await zip({ from: "2026-10-15", to: "2026-10-01" })).statusCode).toBe(400);
    await owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, source, taken_at, storage_key, uploaded_at)
       SELECT $1, $2, gen_random_uuid(), $3, '2026-10-02', $4, $5, 'bulk', 'camera', now(), 'k', now()
         FROM generate_series(1, ${ZIP_MAX_PHOTOS + 1})`,
      [T, P, V1, W, O1],
    );
    const many = await zip({ question_key: "bulk" });
    expect(many.statusCode).toBe(422);
    expect(many.json().code).toBe("export_too_many_photos");
  });
});

describe("own exports of 7 days", () => {
  test("another user's, project's or client's export is 404; the list has only own recent ones", async () => {
    const mine = (await excel(tokens.admin)).json().id as string;
    const theirs = (await excel(tokens.supervisor)).json().id as string;
    // An export of the Platform admin in another tenant.
    const tenant2 = randomUUID();
    const project2 = randomUUID();
    await owner("INSERT INTO tenant (id, name) VALUES ($1, 'Other')", [tenant2]);
    await owner(
      "INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'Other', 'UTC')",
      [project2, tenant2],
    );
    const foreign = randomUUID();
    const old = randomUUID();
    const insert = (id: string, tenant: string, project: string, user: string, at: string) =>
      owner(
        `INSERT INTO report_export (id, tenant_id, project_id, created_by, kind, title, job, created_at, expires_at)
         VALUES ($1, $2, $3, $4, 'zip', 'Photos', '{"kind": "zip"}', $5::timestamptz, $5::timestamptz + interval '7 days')`,
        [id, tenant, project, user, at],
      );
    await insert(foreign, tenant2, project2, USERS.platformAdmin.id, "2026-10-15T09:00:00Z");
    await insert(old, T, P, USERS.projectAdmin.id, "2026-10-07T09:00:00Z");

    const get = (token: string, project: string, id: string) =>
      call("GET", `/projects/${project}/exports/${id}`, token);
    expect((await get(tokens.admin, P, mine)).statusCode).toBe(200);
    expect((await get(tokens.admin, P, theirs)).statusCode).toBe(404);
    expect((await get(tokens.supervisor, P, mine)).statusCode).toBe(404);
    expect((await get(tokens.platform, IDS.otherProject, mine)).statusCode).toBe(404);
    expect((await get(tokens.platform, P, foreign)).statusCode).toBe(404);
    expect((await get(tokens.admin, project2, foreign)).statusCode).toBe(404);
    expect((await get(tokens.admin, P, old)).statusCode).toBe(404);
    const download = await call("POST", `/projects/${P}/exports/${theirs}/download`, tokens.admin);
    expect(download.statusCode).toBe(404);

    const list = await call("GET", `/projects/${P}/exports`, tokens.admin);
    expect(list.statusCode).toBe(200);
    const ids = (list.json() as { id: string }[]).map((e) => e.id);
    expect(ids).toContain(mine);
    expect(ids).not.toContain(theirs);
    expect(ids).not.toContain(old);
    expect(ids).not.toContain(foreign);
    // The observer has a list of their own: none of the others' exports.
    const observers = await call("GET", `/projects/${P}/exports`, tokens.observer);
    expect(observers.statusCode).toBe(200);
    expect(observers.json()).toEqual([]);
  });
});

describe("the client observer (task 5.11, ADR-0074)", () => {
  const hide = async (on: boolean) => {
    const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      hide_staff_names: on,
    });
    expect(res.statusCode, res.body).toBe(200);
  };
  const reportId = async (key: string) =>
    (
      (await call("GET", `/projects/${P}/reports`, tokens.admin)).json() as {
        id: string;
        template_key: string;
      }[]
    ).find((r) => r.template_key === key)?.id;

  test("exports the reports for the client; a report not for the client is 403", async () => {
    const res = await excel(tokens.observer, { filters: undefined });
    expect(res.statusCode, res.body).toBe(202);
    const activity = await excel(tokens.observer, {
      report_id: await reportId("team_activity"),
      filters: undefined,
    });
    expect(activity.statusCode).toBe(403);
  });

  test("with staff names hidden the file has none: no staff column, no name, no filter by one", async () => {
    await hide(true);
    try {
      const res = await excel(tokens.observer, { filters: undefined });
      expect(res.statusCode, res.body).toBe(202);
      const job = await jobOf(res.json().id);
      if (job.kind !== "excel") throw new Error("not excel");
      for (const sheet of job.sheets) {
        // The view as the observer sees it: without `sys.user` and `sys.supervisor`.
        expect(sheet.columns.map((c) => c.field)).not.toContain("sys.user");
        expect(sheet.columns.map((c) => c.type)).not.toContain("user");
        // What the worker writes to the sheet: the rows of the stored query.
        const rows = await runAsWorker(sheet.query);
        expect(JSON.stringify(rows)).not.toContain("Anna");
      }
      expect(JSON.stringify(job.parameters)).not.toContain("Anna");
      // A filter by a person is refused, in Excel and in a ZIP.
      const byUser = await excel(tokens.observer, {
        filters: { field: "sys.user", op: "in", value: [W] },
      });
      expect(byUser.statusCode).toBe(400);
      const zipByUser = await call("POST", `/projects/${P}/exports`, tokens.observer, {
        kind: "zip",
        from: "2026-10-01",
        to: "2026-10-15",
        user_id: W,
      });
      expect(zipByUser.statusCode).toBe(400);
      // The Project admin: as before.
      const admin = await excel(tokens.admin, { filters: undefined });
      const adminJob = await jobOf(admin.json().id);
      if (adminJob.kind !== "excel") throw new Error("not excel");
      expect(adminJob.sheets[1]?.columns[0]?.field).toBe("sys.user");
    } finally {
      await hide(false);
    }
  });

  test("a ZIP of the observer has no photos of tasks", async () => {
    const res = await call("POST", `/projects/${P}/exports`, tokens.observer, {
      kind: "zip",
      from: "2026-10-14",
      to: "2026-10-14",
    });
    expect(res.statusCode, res.body).toBe(202);
    const job = await jobOf(res.json().id);
    if (job.kind !== "zip") throw new Error("not zip");
    expect(job.query.text).toContain("fp.task_id IS NULL");
    // Two photos of questions; the photo of a task is not packed for the client.
    expect(res.json().total).toBe(2);
    const admin = await call("POST", `/projects/${P}/exports`, tokens.admin, {
      kind: "zip",
      from: "2026-10-14",
      to: "2026-10-14",
    });
    const adminJob = await jobOf(admin.json().id);
    if (adminJob.kind !== "zip") throw new Error("not zip");
    expect(adminJob.query.text).not.toContain("task_id IS NULL");
    expect(admin.json().total).toBe(3);
  });
});

describe("the download link", () => {
  test("only when done: 24 hours with the file name, marks the export downloaded", async () => {
    const id = (await excel()).json().id as string;
    const early = await call("POST", `/projects/${P}/exports/${id}/download`, tokens.admin);
    expect(early.statusCode).toBe(409);
    expect(early.json().code).toBe("export_not_ready");
    const key = `exports/${P}/2026/10/${id}.xlsx`;
    await owner(
      "UPDATE report_export SET status = 'done', storage_key = $2, size_bytes = 4096, done_count = 2, finished_at = now() WHERE id = $1",
      [id, key],
    );
    const status = await call("GET", `/projects/${P}/exports/${id}`, tokens.admin);
    expect(status.json()).toMatchObject({ status: "done", progress: 100, size_bytes: 4096 });
    const res = await call("POST", `/projects/${P}/exports/${id}/download`, tokens.admin);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      url: `https://files.test/${key}`,
      expires_at: new Date(NOW.getTime() + EXPORT_LINK_SECONDS * 1000).toISOString(),
    });
    expect(signed.at(-1)).toEqual({
      key,
      options: { ttlSeconds: EXPORT_LINK_SECONDS, fileName: "Plan completion 2026-10-15.xlsx" },
    });
    const after = await call("GET", `/projects/${P}/exports/${id}`, tokens.admin);
    expect(after.json().downloaded).toBe(true);
  });

  test("never lives past the end of the export", async () => {
    const id = (await excel()).json().id as string;
    await owner(
      `UPDATE report_export SET status = 'done', storage_key = 'exports/x.xlsx', size_bytes = 1,
         created_at = $2::timestamptz - interval '7 days' + interval '1 hour',
         expires_at = $2::timestamptz + interval '1 hour' WHERE id = $1`,
      [id, NOW.toISOString()],
    );
    const res = await call("POST", `/projects/${P}/exports/${id}/download`, tokens.admin);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().expires_at).toBe(new Date(NOW.getTime() + 3_600_000).toISOString());
  });
  test("a link of less than a minute is not given: the export is as good as gone", async () => {
    const id = (await excel()).json().id as string;
    await owner(
      `UPDATE report_export SET status = 'done', storage_key = 'exports/x.xlsx', size_bytes = 1,
         created_at = $2::timestamptz - interval '7 days' + interval '30 seconds',
         expires_at = $2::timestamptz + interval '30 seconds' WHERE id = $1`,
      [id, NOW.toISOString()],
    );
    expect(
      (await call("POST", `/projects/${P}/exports/${id}/download`, tokens.admin)).statusCode,
    ).toBe(404);
  });
});

describe("without photo storage", () => {
  test("creating and downloading answer 503", async () => {
    const bare = await harness(undefined, { start: NOW });
    try {
      const login = await bare.app.inject({
        method: "POST",
        url: `${ADMIN}/auth/login`,
        payload: { email: USERS.projectAdmin.email, password: PASSWORD },
      });
      const token = login.json().access_token as string;
      const res = await bare.app.inject({
        method: "POST",
        url: `${ADMIN}/projects/${P}/exports`,
        headers: { authorization: `Bearer ${token}` },
        payload: { kind: "zip", from: "2026-10-01", to: "2026-10-15" },
      });
      expect(res.statusCode).toBe(503);
      const download = await bare.app.inject({
        method: "POST",
        url: `${ADMIN}/projects/${P}/exports/${randomUUID()}/download`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(download.statusCode).toBe(503);
    } finally {
      await bare.close();
    }
  });
});

describe("texts of an export", () => {
  const catalog = {
    fields: new Map([
      [
        "attr.outlet.chain",
        {
          id: "attr.outlet.chain",
          label: "Chain",
          type: "text" as const,
          dimension: true,
          metric: false,
          aggs: [],
          perProduct: false,
          archived: false,
        },
      ],
      [
        "q.format",
        {
          id: "q.format",
          label: "Format",
          type: "select" as const,
          dimension: true,
          metric: false,
          aggs: [],
          perProduct: false,
          archived: false,
          options: { super: "Supermarket" },
        },
      ],
    ]),
    currency: "PLN",
  };
  const ctx = { catalog, today: "2026-10-15", names: new Map([[O1, "Shop One"]]) };

  test("period and filters in words, names instead of ids", () => {
    expect(
      filterLines(
        {
          all: [
            { field: "sys.date", op: "between", value: { relative: "last_7_days" } },
            { field: "attr.outlet.chain", op: "in", value: ["Zabka", "Lidl"] },
            {
              any: [
                { field: "q.format", op: "eq", value: "super" },
                { not: { field: "sys.outlet", op: "eq", value: O1 } },
              ],
            },
            { field: "sys.planned", op: "eq", value: true },
          ],
        },
        ctx,
      ),
    ).toEqual([
      ["Period", "last 7 days (2026-10-09 – 2026-10-15)"],
      ["Filter", "Chain in Zabka, Lidl"],
      ["Filter", "(Format = Supermarket or not (sys.outlet = Shop One))"],
      ["Filter", "sys.planned = yes"],
    ]);
    expect(filterLines(undefined, ctx)).toEqual([["Period", "all dates"]]);
    expect(
      filterLines({ field: "sys.date", op: "gte", value: { relative: "this_month" } }, ctx),
    ).toEqual([["Period", "≥ this month (2026-10-01 – 2026-10-15)"]]);
    expect(
      conditionText(
        {
          field: "sys.date",
          op: "between",
          value: { from: { relative: "prev_month" }, to: "2026-10-05" },
        },
        ctx,
      ),
    ).toBe("sys.date between 2026-09-01 – 2026-10-05");
    expect(
      filterIds({
        all: [
          { field: "sys.outlet", op: "in", value: [O1, "x"] },
          { not: { field: "sys.user", op: "eq", value: W } },
        ],
      }),
    ).toEqual([O1, W]);
  });

  test("sheet names: the view's title when Excel takes it, otherwise «Data», «Data 2»…", () => {
    expect(
      sheetNames([
        "Plan completion",
        "A title that is longer than thirty-one characters",
        "Sales: by chain",
        "plan COMPLETION",
        "Parameters",
        "'quoted'",
        "  Two   spaces ",
        "Data 3",
        "",
      ]),
    ).toEqual([
      "Plan completion",
      "Data 2",
      "Data 3",
      "Data 4",
      "Data 5",
      "Data 6",
      "Two spaces",
      "Data 8",
      "Data 9",
    ]);
    expect(sheetNames(["", "History"])).toEqual(["Data", "Data 2"]);
  });

  test("file names and their download header", () => {
    expect(safeFileName('Plan: a/b "c"\n')).toBe("Plan- a-b -c--");
    expect(safeFileName("   ")).toBe("export");
    expect(attachmentDisposition("Ceny – Łódź.xlsx")).toBe(
      "attachment; filename=\"Ceny _ __d_.xlsx\"; filename*=UTF-8''Ceny%20%E2%80%93%20%C5%81%C3%B3d%C5%BA.xlsx",
    );
  });
});
