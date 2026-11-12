// The standard report «Orders» (task O.16, RFC-7 «Отчётность», scenario O-12, ADR-0140) over known
// rows of `rpt.fact_order` and `rpt.fact_order_line`: the number and sums of orders by staff,
// outlet and day add up to the orders, the lines table, the roles of RFC-5 (the supervisor's
// subtree, the observer) and the list showing the report while orders are on.
import { readFileSync } from "node:fs";
import { instantiateReportTemplate, parseReportTemplate, type ReportDefinition } from "@sfa/config";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** 12:00 in Warsaw: today of the project is 2026-10-15, the last 7 days start on the 9th. */
const START = new Date("2026-10-15T10:00:00Z");

const W = USERS.fieldWorker.id;
const X = USERS.twoProjects.id;
const S = USERS.supervisor.id;
const O1 = "0e000000-0000-4000-8000-000000000001";
const O2 = "0e000000-0000-4000-8000-000000000002";
const P1 = "0f000000-0000-4000-8000-000000000001";
const P2 = "0f000000-0000-4000-8000-000000000002";
const ORDER = (n: number) => `1d000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** Orders of the marts: W (team of S) — three, X (no supervisor) — two, one of them too old. */
const ORDERS = [
  // number, user, supervisor, outlet, date, lines [product, quantity, sum]
  { n: 9, user: W, sup: S, outlet: O1, date: "2026-10-13", lines: [[P1, 2, "19.98"]] },
  {
    n: 10,
    user: W,
    sup: S,
    outlet: O1,
    date: "2026-10-13",
    lines: [
      [P1, 1, "9.99"],
      [P2, 4, "100.0500"],
    ],
  },
  { n: 11, user: W, sup: S, outlet: O2, date: "2026-10-14", lines: [[P2, 1, "25.01"]] },
  { n: 12, user: X, sup: null, outlet: O2, date: "2026-10-14", lines: [[P1, 3, "30.00"]] },
  { n: 3, user: X, sup: null, outlet: O2, date: "2026-09-01", lines: [[P1, 1, "10.00"]] },
] as const;

const template = () =>
  JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/report-templates/orders.json", import.meta.url),
      "utf8",
    ),
  );

function views(): ReportDefinition[] {
  const parsed = parseReportTemplate(template());
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  const result = instantiateReportTemplate(parsed.value, {});
  if (!result.ok) throw new Error(JSON.stringify(result));
  return result.views;
}

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
  for (const [user, role, supervisor] of [
    [W, "field_worker", S],
    [X, "field_worker", null],
    [S, "supervisor", null],
  ] as const) {
    await owner(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [T, P, user, `name-${user.slice(-1)}`, role, supervisor],
    );
  }
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, attributes, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Zabka', 'North', 'Europe/Warsaw', '{}', true),
            ($1, $2, $4, 'O2', 'Shop Two', 'Biedronka', 'South', 'Europe/Warsaw', '{}', true)`,
    [T, P, O1, O2],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, brand, attributes, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', 'Fizz', '{}', true),
            ($1, $2, $4, 'P2', 'Water', 'Aqua', '{}', true)`,
    [T, P, P1, P2],
  );
  for (const o of ORDERS) {
    const total = o.lines.reduce((sum, [, , s]) => sum + Number(s), 0).toFixed(4);
    const quantity = o.lines.reduce((sum, [, q]) => sum + q, 0);
    await owner(
      `INSERT INTO rpt.fact_order (tenant_id, project_id, order_id, order_date, number, user_id,
         supervisor_id, outlet_id, accepted_at, currency, line_count, total_quantity, total_sum,
         total_vat, total_weight_kg, prices_changed)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $4::date + time '09:00', 'PLN', $9, $10, $11, 0, 0, false)`,
      [T, P, ORDER(o.n), o.date, o.n, o.user, o.sup, o.outlet, o.lines.length, quantity, total],
    );
    for (const [position, [product, q, sum]] of o.lines.entries()) {
      await owner(
        `INSERT INTO rpt.fact_order_line (tenant_id, project_id, order_id, position, order_date,
           number, user_id, supervisor_id, outlet_id, product_id, quantity, line_sum, vat, weight_kg)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, 0)`,
        [T, P, ORDER(o.n), position, o.date, o.n, o.user, o.sup, o.outlet, product, q, sum],
      );
    }
  }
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

type Result = {
  columns: { field: string; type: string; currency: string | null }[];
  rows: (string | number | boolean | null)[][];
  labels: Record<string, string>;
};

async function ok(definition: unknown, token = tokens.admin, screen: object = {}): Promise<Result> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${P}/report-runs`,
    headers: { authorization: `Bearer ${token}` },
    payload: { definition, ...screen },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}

const round = (v: unknown) => (typeof v === "number" ? Math.round(v * 100) / 100 : v);
const rounded = (r: Result) => r.rows.map((row) => row.map(round));
const kpi = (metric: string): ReportDefinition => ({
  schema_version: 1,
  title: "x",
  view: "kpi",
  metrics: [{ field: metric }],
});

describe("the report «Orders» (O-12)", () => {
  test("number and sums of orders by staff, outlet and day; the KPI is their total", async () => {
    const [pivot, total] = views();
    const r = await ok(pivot);
    expect(r.columns.map((c) => [c.field, c.type, c.currency])).toEqual([
      ["sys.user", "user", null],
      ["sys.outlet", "outlet", null],
      ["sys.date", "date", null],
      ["sys.orders", "integer", null],
      ["sys.order_sum", "money", null],
    ]);
    // The order of 1 September is out of the last 7 days.
    expect(rounded(r)).toEqual([
      [W, O1, "2026-10-13", 2, 130.02],
      [W, O2, "2026-10-14", 1, 25.01],
      [X, O2, "2026-10-14", 1, 30],
    ]);
    expect(r.labels).toMatchObject({ [W]: "name-5", [O1]: "Shop One" });
    expect(rounded(await ok(total))).toEqual([[185.03]]);
    // The sums of the lines add up to the sums of the orders.
    expect(rounded(await ok(kpi("sys.order_line_sum"), tokens.admin, {}))).toEqual([[195.03]]);
    expect(
      rounded(
        await ok(kpi("sys.order_line_sum"), tokens.admin, {
          period: { from: "2026-10-09", to: "2026-10-15" },
        }),
      ),
    ).toEqual(rounded(await ok(total)));
  });

  test("the lines table: newest order number first (10 before 9), SKU, quantity, sum", async () => {
    const [, , lines] = views();
    const r = await ok(lines);
    expect(r.columns.map((c) => c.field)).toEqual([
      "sys.order",
      "sys.outlet",
      "sys.product",
      "sys.order_quantity",
      "sys.order_line_sum",
    ]);
    expect(rounded(r)).toEqual([
      [12, O2, P1, 3, 30],
      [11, O2, P2, 1, 25.01],
      [10, O1, P1, 1, 9.99],
      [10, O1, P2, 4, 100.05],
      [9, O1, P1, 2, 19.98],
    ]);
    expect(r.labels[P2]).toBe("Water");
  });

  test("other fields of orders: supervisor, chain, brand, order lines, a filter by number", async () => {
    const r = await ok({
      schema_version: 1,
      title: "x",
      view: "table",
      rows: ["sys.supervisor", "attr.outlet.chain"],
      metrics: [{ field: "sys.orders" }, { field: "sys.order_lines" }],
    });
    expect(rounded(r)).toEqual([
      [S, "Biedronka", 1, 1],
      [S, "Zabka", 2, 3],
      [null, "Biedronka", 2, 2],
    ]);
    const brands = await ok({
      schema_version: 1,
      title: "x",
      view: "table",
      rows: ["attr.product.brand"],
      metrics: [{ field: "sys.order_quantity" }],
      filters: { field: "sys.order", op: "in", value: [9, 10] },
    });
    expect(rounded(brands)).toEqual([
      ["Aqua", 4],
      ["Fizz", 3],
    ]);
  });

  test("an order metric by SKU, or the order number next to visits, is refused", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/report-runs`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: {
        definition: {
          schema_version: 1,
          title: "x",
          view: "table",
          rows: ["sys.product"],
          metrics: [{ field: "sys.orders" }],
        },
      },
    });
    expect(res.statusCode).toBe(400);
    expect(res.body).toContain("order metrics");
    const visits = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/report-runs`,
      headers: { authorization: `Bearer ${tokens.admin}` },
      payload: {
        definition: {
          schema_version: 1,
          title: "x",
          view: "table",
          rows: ["sys.order"],
          metrics: [{ field: "sys.visits" }],
        },
      },
    });
    expect(visits.statusCode).toBe(400);
  });
});

describe("roles (RFC-5 «Для кого»)", () => {
  test("the supervisor sees the orders of their subtree, the observer — the whole project", async () => {
    const [pivot, total, lines] = views();
    expect(rounded(await ok(pivot, tokens.supervisor)).map((row) => row[0])).toEqual([W, W]);
    expect(rounded(await ok(total, tokens.supervisor))).toEqual([[155.03]]);
    expect((await ok(lines, tokens.supervisor)).rows.map((row) => row[0])).toEqual([11, 10, 10, 9]);
    expect(rounded(await ok(total, tokens.observer))).toEqual([[185.03]]);
    expect(rounded(await ok(pivot, tokens.observer))).toEqual(rounded(await ok(pivot)));
  });

  test("O-12: the Project admin filters by the supervisor S — the orders of S's team", async () => {
    const [pivot, total, lines] = views();
    const bySupervisor = { filters: { field: "sys.supervisor", op: "eq", value: S } };
    expect(rounded(await ok(pivot, tokens.admin, bySupervisor))).toEqual([
      [W, O1, "2026-10-13", 2, 130.02],
      [W, O2, "2026-10-14", 1, 25.01],
    ]);
    expect(rounded(await ok(total, tokens.admin, bySupervisor))).toEqual([[155.03]]);
    // The lines of the same orders add up to the same sum.
    const lineRows = await ok(lines, tokens.admin, bySupervisor);
    expect(lineRows.rows.map((row) => row[0])).toEqual([11, 10, 10, 9]);
    expect(rounded(await ok(kpi("sys.order_line_sum"), tokens.admin, bySupervisor))).toEqual([
      [155.03],
    ]);
  });

  test("listed while orders are on — for the observer too; it runs by id", async () => {
    const list = async (token: string) => {
      const res = await h.app.inject({
        method: "GET",
        url: `${ADMIN}/projects/${P}/reports`,
        headers: { authorization: `Bearer ${token}` },
      });
      expect(res.statusCode, res.body).toBe(200);
      return res.json() as { id: string; template_key: string | null; title: string }[];
    };
    const keys = async (token: string) => (await list(token)).map((r) => r.template_key);
    expect(await keys(tokens.admin)).not.toContain("orders");
    await query(
      h.db.ownerUrl,
      "UPDATE project SET orders_enabled = true, order_vat_rate = 23 WHERE id = $1",
      [P],
    );
    expect(await keys(tokens.admin)).toContain("orders");
    expect(await keys(tokens.supervisor)).toContain("orders");
    expect(await keys(tokens.observer)).toContain("orders");
    const entry = (await list(tokens.admin)).find((r) => r.template_key === "orders");
    expect(entry?.title).toBe("Orders");
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/reports/${entry?.id}/run`,
      headers: { authorization: `Bearer ${tokens.supervisor}` },
      payload: { view: 1 },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(rounded(res.json())).toEqual([[155.03]]);
    const ru = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${P}/reports`,
      headers: { authorization: `Bearer ${tokens.admin}`, "accept-language": "ru" },
    });
    const orders = (ru.json() as { template_key: string; title: string }[]).find(
      (r) => r.template_key === "orders",
    );
    expect(orders?.title).toBe("Заказы");
  });

  test("an observer of a project hiding names: the report without staff, sums as they are", async () => {
    await query(
      h.db.ownerUrl,
      "UPDATE project SET orders_enabled = true, order_vat_rate = 23, hide_staff_names = true WHERE id = $1",
      [P],
    );
    try {
      const list = await h.app.inject({
        method: "GET",
        url: `${ADMIN}/projects/${P}/reports`,
        headers: { authorization: `Bearer ${tokens.observer}` },
      });
      const entry = (list.json() as { id: string; template_key: string | null }[]).find(
        (r) => r.template_key === "orders",
      );
      expect(entry).toBeDefined();
      const run = (view: number, token = tokens.observer, screen: object = {}) =>
        h.app.inject({
          method: "POST",
          url: `${ADMIN}/projects/${P}/reports/${entry?.id}/run`,
          headers: { authorization: `Bearer ${token}` },
          payload: { view, ...screen },
        });
      const pivot = await run(0);
      expect(pivot.statusCode, pivot.body).toBe(200);
      const fields = (pivot.json() as Result).columns.map((c) => c.field);
      expect(fields).not.toContain("sys.user");
      expect(fields).toContain("sys.outlet");
      expect(pivot.body).not.toContain("name-");
      expect(rounded(pivot.json())).toEqual([
        [O1, "2026-10-13", 2, 130.02],
        [O2, "2026-10-14", 2, 55.01],
      ]);
      expect(rounded((await run(1)).json())).toEqual([[185.03]]);
      // A filter by a person, or the person as a field — 400, as in the other reports.
      const bySupervisor = await run(1, tokens.observer, {
        filters: { field: "sys.supervisor", op: "eq", value: S },
      });
      expect(bySupervisor.statusCode).toBe(400);
      const byUser = await h.app.inject({
        method: "POST",
        url: `${ADMIN}/projects/${P}/report-runs`,
        headers: { authorization: `Bearer ${tokens.observer}` },
        payload: { definition: { ...views()[0] } },
      });
      expect(byUser.statusCode).toBe(400);
      // The Project admin keeps the names.
      expect((await run(0, tokens.admin)).json().labels[W]).toBe("name-5");
    } finally {
      await query(h.db.ownerUrl, "UPDATE project SET hide_staff_names = false WHERE id = $1", [P]);
    }
  });
});
