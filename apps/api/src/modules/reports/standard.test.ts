// Standard reports of a project and the settings «Reports» (task 5.5, ADR-0066): a new and an
// existing project get the 7 reports, single fitting questions are chosen automatically, a wrong
// choice is 400, a report without its question is «not configured».
import { readFileSync } from "node:fs";
import { standardReportTemplates } from "@sfa/config";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { ProjectCatalog } from "./catalog.ts";
import { bindingProblem, candidates, missingParams, sameJson, withAutoPicks } from "./standard.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
const OWN = "1d000000-0000-4000-8000-000000000001";
const STALE = "1d000000-0000-4000-8000-000000000002";
const RETIRED = "1d000000-0000-4000-8000-000000000003";
const ORDER = [
  "plan_completion",
  "team_activity",
  "availability",
  "prices",
  "promo",
  "photos",
  "tasks",
  "answers",
];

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
    `INSERT INTO product_attribute (tenant_id, project_id, key, name, active)
     VALUES ($1, $2, 'rrp', 'RRP', true), ($1, $2, 'old_price', 'Old price', false)`,
    [T, P],
  );
  // An existing project before 5.5: a standard report with outdated views, an own report and a
  // report of a template no longer in the repository.
  await owner(
    `INSERT INTO report (id, tenant_id, project_id, template_key, views, created_at) VALUES
       ($1, $4, $5, 'plan_completion', '[{"schema_version": 1, "title": "Old", "view": "photos"}]', '2026-01-01'),
       ($2, $4, $5, NULL, '[{"schema_version": 1, "title": "Mine", "view": "photos"}]', '2026-01-02'),
       ($3, $4, $5, 'retired', '[{"schema_version": 1, "title": "Gone", "view": "photos"}]', '2026-01-03')`,
    [STALE, OWN, RETIRED, T, P],
  );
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
  h = await harness(undefined, { seed });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
});

afterAll(async () => {
  await h?.close();
});

type Entry = {
  id: string;
  template_key: string | null;
  title: string;
  visible_to_client: boolean;
  missing_params: string[];
  views: Record<string, unknown>[];
};

const call = (
  method: "GET" | "PATCH" | "POST",
  url: string,
  token = tokens.admin,
  payload?: object,
) =>
  h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });

async function list(project = P, token = tokens.admin): Promise<Entry[]> {
  const res = await call("GET", `/projects/${project}/reports`, token);
  expect(res.statusCode).toBe(200);
  return res.json();
}

const byKey = (entries: Entry[], key: string) => {
  const found = entries.find((e) => e.template_key === key);
  if (found === undefined) throw new Error(`no ${key}`);
  return found;
};

const reportRows = (project: string) =>
  query<{ template_key: string | null; n: string }>(
    h.db.ownerUrl,
    "SELECT template_key, count(*) AS n FROM report WHERE project_id = $1 GROUP BY template_key ORDER BY template_key",
    [project],
  );

describe("an existing project", () => {
  test("gets the 8 standard reports with its single fitting questions chosen", async () => {
    const entries = await list();
    expect(entries.map((e) => e.template_key)).toEqual([...ORDER, null]);
    expect(entries.every((e) => e.missing_params.length === 0)).toBe(true);
    expect(entries.at(-1)).toMatchObject({ id: OWN, title: "Mine", visible_to_client: false });
    expect(byKey(entries, "team_activity")).toMatchObject({
      title: "Team activity",
      visible_to_client: false,
    });
    // The outdated row keeps its id and follows the template; the retired one is not listed.
    expect(byKey(entries, "plan_completion").id).toBe(STALE);
    expect(byKey(entries, "plan_completion").views[0]?.view).toBe("pivot");
    expect(entries.some((e) => e.id === RETIRED)).toBe(false);
    const availability = JSON.stringify(byKey(entries, "availability").views);
    expect(availability).toContain('"q.on_shelf"');
    expect(JSON.stringify(byKey(entries, "promo").views)).toContain('"q.promo_period"');
    // The RRP is never chosen automatically: prices without the deviation.
    expect(JSON.stringify(byKey(entries, "prices").views)).not.toContain("deviation_pct");

    const [row] = await query<{ report_params: unknown }>(
      h.db.ownerUrl,
      "SELECT report_params FROM project WHERE id = $1",
      [P],
    );
    expect(row?.report_params).toEqual({
      availability: "on_shelf",
      price: "shelf_price",
      promo: "promo_period",
    });
    // A second list writes nothing new.
    const before = await reportRows(P);
    expect(await list()).toEqual(entries);
    expect(await reportRows(P)).toEqual(before);
  });

  test("in Russian: titles of reports and views, labels of metrics (ADR-0094 п. 8, R-4)", async () => {
    const res = await h.app.inject({
      url: `${ADMIN}/projects/${P}/reports`,
      headers: { authorization: `Bearer ${tokens.admin}`, "accept-language": "ru" },
    });
    expect(res.statusCode).toBe(200);
    const entries: Entry[] = res.json();
    expect(entries.map((e) => e.title)).toEqual([
      "Выполнение плана",
      "Активность команды",
      "Наличие (OOS)",
      "Цены",
      "Промо",
      "Фотоотчёт",
      "Задачи",
      "Ответы",
      // An own report is the project's text.
      "Mine",
    ]);
    const availability = byKey(entries, "availability");
    expect(availability.views.map((v) => v.title)).toEqual([
      "OOS по SKU, сетям и регионам",
      "OOS по неделям",
      "OOS",
    ]);
    expect(availability.views[0]?.metrics).toEqual([
      expect.objectContaining({ field: "q.on_shelf", label: "OOS, %" }),
      expect.objectContaining({ field: "q.on_shelf", label: "Проверки" }),
    ]);
    // The stored views stay English: the language is of the response, not of the row.
    const [stored] = await query<{ views: { title: string }[] }>(
      h.db.ownerUrl,
      "SELECT views FROM report WHERE id = $1",
      [availability.id],
    );
    expect(stored?.views[0]?.title).toBe("OOS by SKU, chain and region");
    // A run: the columns the screen and Excel show.
    const run = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${byKey(entries, "tasks").id}/run`,
      headers: { authorization: `Bearer ${tokens.admin}`, "accept-language": "ru" },
      payload: { view: 0 },
    });
    expect(run.statusCode, run.body).toBe(200);
    expect(run.json().columns.map((c: { label: string }) => c.label)).toEqual([
      "Сотрудник",
      "Задачи",
      "Выполнено",
      "Просрочено",
      "Отменено",
      "Выполнено задач, %",
    ]);
  });

  test("the settings show the choices and what can be chosen", async () => {
    const res = await call("GET", `/projects/${P}/report-settings`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      availability: {
        key: "on_shelf",
        label: expect.any(String),
        candidates: [{ key: "on_shelf", label: expect.any(String) }],
      },
      price: {
        key: "shelf_price",
        label: expect.any(String),
        candidates: [{ key: "shelf_price", label: expect.any(String) }],
      },
      rrp: { key: null, label: null, candidates: [{ key: "rrp", label: "RRP" }] },
      promo: {
        key: "promo_period",
        label: expect.any(String),
        candidates: [{ key: "promo_period", label: expect.any(String) }],
      },
      hide_staff_names: false,
    });
  });

  test("«Hide staff names from the client» is saved and read back (ADR-0074 п. 5)", async () => {
    const on = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      hide_staff_names: true,
    });
    expect(on.statusCode, on.body).toBe(200);
    expect(on.json()).toMatchObject({ hide_staff_names: true, availability: { key: "on_shelf" } });
    expect((await call("GET", `/projects/${P}`)).json().hide_staff_names).toBe(true);
    // A change of a question leaves the flag as it is.
    const params = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      promo: "promo_period",
    });
    expect(params.json().hide_staff_names).toBe(true);
    const off = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      hide_staff_names: false,
    });
    expect(off.json().hide_staff_names).toBe(false);
    const bad = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      hide_staff_names: "yes",
    });
    expect(bad.statusCode).toBe(400);
  });

  test("choosing the RRP adds the deviation to prices", async () => {
    const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      rrp: "rrp",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().rrp).toMatchObject({ key: "rrp", label: "RRP" });
    expect(res.json().availability.key).toBe("on_shelf");
    const prices = byKey(await list(), "prices");
    expect(JSON.stringify(prices.views)).toContain('"baseline":"attr.product.rrp"');
  });

  test.each([
    ["availability", "shelf_price", "body/availability: shelf_price does not fit"],
    ["price", "promo_price", "body/price: promo_price does not fit"],
    ["promo", "nothing", "body/promo: There is no question nothing"],
    ["rrp", "brand", "body/rrp: brand is not an active SKU attribute"],
    ["rrp", "old_price", "body/rrp: old_price is not an active SKU attribute"],
  ])("a %s of the wrong kind (%s) is 400 and changes nothing", async (param, key, message) => {
    const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      availability: "on_shelf",
      [param]: key,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain(message);
    const settings = (await call("GET", `/projects/${P}/report-settings`)).json();
    expect(settings.availability.key).toBe("on_shelf");
    expect(settings.rrp.key).toBe("rrp");
  });

  test("a cleared question makes the report «not configured», and it is not chosen again", async () => {
    const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      availability: null,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().availability).toMatchObject({ key: null, label: null });
    const availability = byKey(await list(), "availability");
    expect(availability.missing_params).toEqual(["availability"]);
    expect(JSON.stringify(availability.views)).toContain("{{availability}}");

    const run = await call(
      "POST",
      `/projects/${P}/reports/${availability.id}/run`,
      tokens.admin,
      {},
    );
    expect(run.statusCode).toBe(409);
    expect(run.json()).toMatchObject({
      code: "report_not_configured",
      missing_params: ["availability"],
    });
    expect((await call("GET", `/projects/${P}/report-settings`)).json().availability.key).toBe(
      null,
    );

    const back = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      availability: "on_shelf",
    });
    expect(back.statusCode).toBe(200);
    const again = await call(
      "POST",
      `/projects/${P}/reports/${availability.id}/run`,
      tokens.admin,
      {},
    );
    expect(again.statusCode).toBe(200);
  });
});

describe("a new project", () => {
  test("gets the reports at once; those needing a question wait for it", async () => {
    const created = await call("POST", `/tenants/${T}/projects`, tokens.platform, {
      name: "Fresh",
      timezone: "Europe/Warsaw",
    });
    expect(created.statusCode).toBe(201);
    const project = created.json().id as string;
    // Two lists at once write each report once.
    const [entries] = await Promise.all([
      list(project, tokens.platform),
      list(project, tokens.platform),
    ]);
    expect(entries?.map((e) => e.template_key)).toEqual(ORDER);
    expect(
      Object.fromEntries((entries ?? []).map((e) => [e.template_key, e.missing_params])),
    ).toEqual({
      plan_completion: [],
      team_activity: [],
      availability: ["availability"],
      prices: ["price"],
      promo: ["promo"],
      photos: [],
      tasks: [],
      answers: [],
    });
    expect((await reportRows(project)).every((r) => r.n === "1")).toBe(true);
    // «Orders» has its row too, out of the list while orders are off (ADR-0140 п. 7).
    expect(await reportRows(project)).toHaveLength(9);

    const plan = byKey(entries ?? [], "plan_completion");
    const run = await call(
      "POST",
      `/projects/${project}/reports/${plan.id}/run`,
      tokens.platform,
      {},
    );
    expect(run.statusCode).toBe(200);
    const settings = (
      await call("GET", `/projects/${project}/report-settings`, tokens.platform)
    ).json();
    expect(settings.availability).toEqual({ key: null, label: null, candidates: [] });
  });
});

describe("writes at once", () => {
  const params = async () =>
    (
      await query<{ report_params: Record<string, unknown> }>(
        h.db.ownerUrl,
        "SELECT report_params FROM project WHERE id = $1",
        [P],
      )
    )[0]?.report_params;

  test("a cleared question survives a list running at the same time", async () => {
    await query(h.db.ownerUrl, "UPDATE project SET report_params = '{}' WHERE id = $1", [P]);
    const [patch] = await Promise.all([
      call("PATCH", `/projects/${P}/report-settings`, tokens.admin, { availability: null }),
      list(),
    ]);
    expect(patch.statusCode).toBe(200);
    expect((await params())?.availability).toBeNull();
    expect(byKey(await list(), "availability").missing_params).toEqual(["availability"]);
  });

  test("two changes at once both stay", async () => {
    const [a, b] = await Promise.all([
      call("PATCH", `/projects/${P}/report-settings`, tokens.admin, { rrp: "rrp" }),
      call("PATCH", `/projects/${P}/report-settings`, tokens.admin, { promo: null }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(await params()).toMatchObject({ rrp: "rrp", promo: null, availability: null });
  });

  test("a chosen key no longer in the config can be sent again unchanged", async () => {
    await query(
      h.db.ownerUrl,
      `UPDATE project SET report_params = report_params || '{"price": "old_price_q"}' WHERE id = $1`,
      [P],
    );
    const res = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      price: "old_price_q",
      availability: "on_shelf",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().price).toMatchObject({ key: "old_price_q", label: null });
    const other = await call("PATCH", `/projects/${P}/report-settings`, tokens.admin, {
      promo: "old_price_q",
    });
    expect(other.statusCode).toBe(400);
  });
});

describe("rights", () => {
  test("a supervisor sees the reports, not the settings; the observer — only reports for the client", async () => {
    expect((await list(P, tokens.supervisor)).length).toBe(9);
    for (const token of [tokens.supervisor, tokens.observer]) {
      for (const method of ["GET", "PATCH"] as const) {
        const res = await call(method, `/projects/${P}/report-settings`, token, {});
        expect(res.statusCode).toBe(403);
      }
    }
    const client = await list(P, tokens.observer);
    expect(client.map((e) => e.template_key)).toEqual([
      "plan_completion",
      "availability",
      "prices",
      "promo",
      "photos",
      "answers",
    ]);
    // Names are not hidden: the views are those of the Project admin.
    const admin = await list();
    for (const e of client) expect(e).toEqual(byKey(admin, e.template_key ?? ""));
  });

  test("a project of another client or not visible is 404", async () => {
    const other = "0d000000-0000-4000-8000-0000000000aa";
    expect((await call("GET", `/projects/${other}/reports`)).statusCode).toBe(404);
    expect((await call("GET", `/projects/${other}/report-settings`)).statusCode).toBe(404);
    expect((await call("GET", `/projects/${IDS.otherProject}/reports`)).statusCode).toBe(404);
  });
});

describe("units", () => {
  const field = (id: string, type: string, extra: object = {}) =>
    [
      id,
      {
        id,
        label: id,
        type,
        dimension: true,
        metric: true,
        aggs: [],
        perProduct: false,
        archived: false,
        ...extra,
      },
    ] as const;
  const catalog = {
    fields: new Map([
      field("q.a", "boolean", { perProduct: true }),
      field("q.b", "boolean", { perProduct: true }),
      field("q.c", "money", { perProduct: true, archived: true }),
      field("q.d", "daterange"),
      field("attr.product.brand", "text"),
      field("attr.product.rrp", "text"),
    ]),
    currency: undefined,
  } as unknown as ProjectCatalog;

  test("candidates and auto picks", () => {
    expect(candidates(catalog, "availability").map((c) => c.key)).toEqual(["a", "b"]);
    expect(candidates(catalog, "price")).toEqual([]);
    expect(candidates(catalog, "rrp").map((c) => c.key)).toEqual(["rrp"]);
    expect(withAutoPicks(catalog, {})).toEqual({ params: { promo: "d" }, changed: true });
    expect(withAutoPicks(catalog, { promo: null })).toEqual({
      params: { promo: null },
      changed: false,
    });
    // A chosen key stays, whatever the candidates now.
    expect(withAutoPicks(catalog, { availability: "x", promo: "y" })).toEqual({
      params: { availability: "x", promo: "y" },
      changed: false,
    });
    expect(bindingProblem(catalog, "price", "c")).toContain("c does not fit");
    expect(bindingProblem(catalog, "availability", "b")).toBeUndefined();
  });

  test("missing parameters are the required ones left in the views", () => {
    const prices = standardReportTemplates().find((t) => t.key === "prices");
    if (prices === undefined) throw new Error("no prices");
    expect(missingParams(prices, prices.views)).toEqual(["price"]);
    expect(missingParams(prices, [{ title: "x" }])).toEqual([]);
  });

  test("JSON compares regardless of key order", () => {
    expect(sameJson({ a: 1, b: [{ c: 2, d: 3 }] }, { b: [{ d: 3, c: 2 }], a: 1 })).toBe(true);
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false);
  });
});
