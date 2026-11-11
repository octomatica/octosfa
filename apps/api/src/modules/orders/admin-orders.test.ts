// O-6, O-10, O-11 (task O.10, ADR-0136) against Postgres in a container: the order list of the
// admin with its filters and pages, the card (header, lines, final lines, sums, «prices changed»,
// the transfer), who sees what — Platform admin and the Project admin all, a supervisor their
// subtree, the observer all and read only with hidden names — and the export of the list to Excel:
// the queries the worker runs give the rows of the list. Orders are written as the owner, as the
// acceptance of O.7 leaves them (its own rules are in accept-orders.test.ts).
import type { ExportSheet, ReportExportJob } from "@sfa/db";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { decodeCursor, encodeCursor } from "./admin.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
/** Team 1: the field worker under the supervisor. Team 2: another field worker, no supervisor. */
const W1 = USERS.fieldWorker.id;
const W2 = USERS.noPassword.id;
const S = USERS.supervisor.id;

const id = (kind: number, n: number) =>
  `0a4${kind.toString(16)}0000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const OUTLET = { shop: id(1, 1), kiosk: id(1, 2) };
const SKU = { juice: id(2, 1), water: id(2, 2) };
const PRICE_LIST = id(3, 1);
const WAREHOUSE = id(4, 1);
const COUNTERPARTY = id(5, 1);
const CONTRACT = { shop: id(6, 1), kiosk: id(6, 2) };
const ORDER = { a: id(7, 1), b: id(7, 2), c: id(7, 3) };

const storage: PhotoStorage = {
  uploadUrl: async () => {
    throw new Error("not used");
  },
  putObject: async () => {},
  objectSize: async () => undefined,
  deleteObject: async () => {},
  downloadUrl: async (key, now) => ({ url: `https://files.test/${key}`, expiresAt: now }),
};

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W1],
  );
  await owner(
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $3, $4, 'O-1', 'Shop One', 'Europe/Warsaw'),
            ($2, $3, $4, 'O-2', 'Kiosk Two', 'Europe/Warsaw')`,
    [OUTLET.shop, OUTLET.kiosk, T, P],
  );
  await owner(
    `INSERT INTO product (id, tenant_id, project_id, external_code, name, weight_kg, active)
     VALUES ($1, $3, $4, 'SKU-1', 'Juice', 1, true), ($2, $3, $4, 'SKU-2', 'Water', 0.5, true)`,
    [SKU.juice, SKU.water, T, P],
  );
  await owner(
    `INSERT INTO price_list (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'PL-1', 'Base')`,
    [PRICE_LIST, T, P],
  );
  await owner(
    `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'W-1', 'Main')`,
    [WAREHOUSE, T, P],
  );
  await owner(
    `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'C-1', 'Chain LLC')`,
    [COUNTERPARTY, T, P],
  );
  await owner(
    `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                           counterparty_id, price_list_id, active)
     VALUES ($1, $3, $4, 'K-1', 'Shop contract', $5, $7, $8, true),
            ($2, $3, $4, 'K-2', 'Kiosk contract', $6, $7, $8, true)`,
    [CONTRACT.shop, CONTRACT.kiosk, T, P, OUTLET.shop, OUTLET.kiosk, COUNTERPARTY, PRICE_LIST],
  );
  // A: team 1 at the shop, 2026-11-09 23:30 in Warsaw (the 9th there, the 9th in UTC too), prices
  // changed (O-6: the phone had 100.00, the server took 110.00), sent by the webhook.
  // B: team 2 at the kiosk, 2026-11-10 00:30 in Warsaw (still the 9th in UTC), failed.
  // C: team 1 at the kiosk on the 11th, no connector.
  const orders: [string, number, string, string, string, string, string, string | null][] = [
    [ORDER.a, 1, W1, OUTLET.shop, CONTRACT.shop, "2026-11-09T22:30:00Z", "330.0000", "300.00"],
    [ORDER.b, 2, W2, OUTLET.kiosk, CONTRACT.kiosk, "2026-11-09T23:30:00Z", "20.0000", "20.00"],
    [ORDER.c, 3, W1, OUTLET.kiosk, CONTRACT.kiosk, "2026-11-11T08:00:00Z", "10.0000", null],
  ];
  for (const [orderId, n, user, outlet, contract, at, sum, device] of orders) {
    await owner(
      `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, contract_id,
         warehouse_id, price_list_id, delivery_date, currency, line_count, total_quantity,
         total_sum, total_vat, total_weight_kg, device_total_sum, prices_changed, content_hash,
         created_on_device_at, accepted_at, comment)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, '2026-11-14', 'PLN', 1, 3, $10, 0, 3, $11,
         $12, 'h', $13, $13, $14)`,
      [
        orderId,
        T,
        P,
        n,
        user,
        outlet,
        contract,
        WAREHOUSE,
        PRICE_LIST,
        sum,
        device,
        device !== null && Number(device) !== Number(sum),
        at,
        n === 1 ? "Ring twice" : null,
      ],
    );
    await owner(
      `INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id, quantity,
         price_list_id, unit_price, discounted_unit_price, line_sum, vat_rate, vat, weight_kg)
       VALUES ($1, $2, $3, 0, $4, 3, $5, 110, 110, $6, 23, 0, 3)`,
      [T, P, orderId, SKU.juice, PRICE_LIST, sum],
    );
  }
  await owner(
    `UPDATE sales_order SET transfer_status = 'sent', transfer_attempts = 2,
            transferred_at = '2026-11-10T08:00:00Z' WHERE id = $1`,
    [ORDER.a],
  );
  await owner(
    `UPDATE sales_order SET transfer_status = 'failed', transfer_attempts = 1,
            transfer_error = 'HTTP 500: oops', transfer_next_at = '2026-11-11T09:00:00Z'
      WHERE id = $1`,
    [ORDER.b],
  );
  await owner(
    `INSERT INTO sales_order_final_line (tenant_id, project_id, order_id, position, product_id,
       quantity, unit_price, line_sum, vat, weight_kg)
     VALUES ($1, $2, $3, 0, $4, 2, 110, 220, 0, 2)`,
    [T, P, ORDER.a, SKU.juice],
  );
}

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "" };

beforeAll(async () => {
  h = await harness(undefined, { seed, storage, start: new Date("2026-11-11T10:00:00Z") });
  for (const role of Object.keys(tokens) as (keyof typeof tokens)[]) {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/auth/login`,
      payload: { email: USERS[role].email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    tokens[role] = res.json().access_token;
  }
}, 120_000);
afterAll(() => h?.close());

const get = (path: string, as = tokens.projectAdmin, q: Record<string, string> = {}) =>
  h.app.inject({
    method: "GET",
    url: `${ADMIN}/projects/${P}/${path}`,
    headers: { authorization: `Bearer ${as}` },
    query: q,
  });

const post = (path: string, as: string, payload: Record<string, unknown>) =>
  h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${P}/${path}`,
    headers: { authorization: `Bearer ${as}`, "accept-language": "en" },
    payload,
  });

const numbers = (body: { orders: { number: number }[] }) => body.orders.map((o) => o.number);

const owner = (text: string, params: unknown[] = []) => query(h.db.ownerUrl, text, params);

const setHidden = (on: boolean) =>
  owner("UPDATE project SET hide_staff_names = $2 WHERE id = $1", [P, on]);

describe("the list", () => {
  test("newest first, with the outlet, the author, sums and the transfer", async () => {
    const res = await get("orders");
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(numbers(body)).toEqual([3, 2, 1]);
    expect(body.next_cursor).toBeNull();
    expect(body.orders[2]).toEqual({
      id: ORDER.a,
      number: 1,
      accepted_at: "2026-11-09T22:30:00.000Z",
      delivery_date: "2026-11-14",
      author: { id: W1, name: "fieldWorker" },
      outlet: { id: OUTLET.shop, external_code: "O-1", name: "Shop One" },
      line_count: 1,
      total_quantity: 3,
      total_sum: "330.0000",
      total_vat: "0.0000",
      currency: "PLN",
      device_total_sum: "300.0000",
      prices_changed: true,
      transfer: {
        status: "sent",
        attempts: 2,
        error: null,
        transferred_at: "2026-11-10T08:00:00.000Z",
        next_at: null,
      },
    });
    expect(body.orders[1].transfer).toMatchObject({ status: "failed", error: "HTTP 500: oops" });
    expect(body.orders[0].transfer.status).toBeNull();
  });

  test("the day is the project's (Warsaw), both ends inclusive", async () => {
    // B was accepted at 00:30 on the 10th in Warsaw: it is not an order of the 9th.
    expect(
      numbers((await get("orders", undefined, { from: "2026-11-09", to: "2026-11-09" })).json()),
    ).toEqual([1]);
    expect(numbers((await get("orders", undefined, { from: "2026-11-10" })).json())).toEqual([
      3, 2,
    ]);
    expect(numbers((await get("orders", undefined, { to: "2026-11-10" })).json())).toEqual([2, 1]);
    const wrong = await get("orders", undefined, { from: "2026-11-10", to: "2026-11-09" });
    expect(wrong.statusCode).toBe(400);
  });

  test("by outlet code or name, person and transfer status", async () => {
    expect(numbers((await get("orders", undefined, { outlet: "kiosk" })).json())).toEqual([3, 2]);
    expect(numbers((await get("orders", undefined, { outlet: "o-1" })).json())).toEqual([1]);
    expect(numbers((await get("orders", undefined, { outlet: "100%" })).json())).toEqual([]);
    expect(numbers((await get("orders", undefined, { user_id: W2 })).json())).toEqual([2]);
    for (const [status, expected] of [
      ["sent", [1]],
      ["failed", [2]],
      ["pending", []],
      ["none", [3]],
    ] as const) {
      const res = await get("orders", undefined, { transfer_status: status });
      expect(numbers(res.json()), status).toEqual(expected);
    }
  });

  test("pages by the cursor; a foreign cursor is 400", async () => {
    const first = (await get("orders", undefined, { limit: "2" })).json();
    expect(numbers(first)).toEqual([3, 2]);
    expect(first.next_cursor).toEqual(expect.any(String));
    const second = (
      await get("orders", undefined, { limit: "2", cursor: first.next_cursor })
    ).json();
    expect(numbers(second)).toEqual([1]);
    expect(second.next_cursor).toBeNull();
    expect((await get("orders", undefined, { cursor: "nope" })).statusCode).toBe(400);
    expect(decodeCursor(Buffer.from('["x","y"]').toString("base64url"))).toBeUndefined();
    const c = { exact: "2026-11-09T22:30:00.123456Z", id: ORDER.a };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });

  test("O-11: Project admin, Platform admin and the observer see all; the supervisor their subtree", async () => {
    for (const as of [tokens.projectAdmin, tokens.platformAdmin, tokens.observer]) {
      expect(numbers((await get("orders", as)).json())).toEqual([3, 2, 1]);
    }
    expect(numbers((await get("orders", tokens.supervisor)).json())).toEqual([3, 1]);
    // A person outside the subtree filters down to nothing.
    expect(numbers((await get("orders", tokens.supervisor, { user_id: W2 })).json())).toEqual([]);
  });

  test("names hidden from the observer: «Staff member», and no filter by a person", async () => {
    await setHidden(true);
    try {
      const res = await get("orders", tokens.observer);
      expect(res.json().orders.map((o: { author: { name: string } }) => o.author.name)).toEqual([
        "Staff member",
        "Staff member",
        "Staff member",
      ]);
      expect((await get("orders", tokens.observer, { user_id: W1 })).statusCode).toBe(400);
      // Not hidden from the agency.
      expect((await get("orders")).json().orders[0].author.name).toBe("fieldWorker");
    } finally {
      await setHidden(false);
    }
  });

  test("another project is 404; no token is 401", async () => {
    const other = await h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${IDS.otherProject}/orders`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
    });
    expect(other.statusCode).toBe(404);
    expect(
      (await h.app.inject({ method: "GET", url: `${ADMIN}/projects/${P}/orders` })).statusCode,
    ).toBe(401);
  });
});

describe("the card", () => {
  test("O-6: header, lines, final lines, sums, prices changed and the phone total", async () => {
    const res = await get(`orders/${ORDER.a}`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({
      number: 1,
      status: "accepted",
      contract: { external_code: "K-1", name: "Shop contract" },
      counterparty: { external_code: "C-1", name: "Chain LLC" },
      warehouse: { external_code: "W-1", name: "Main" },
      price_list: { external_code: "PL-1", name: "Base" },
      delivery_method: null,
      promo: null,
      comment: "Ring twice",
      total_sum: "330.0000",
      device_total_sum: "300.0000",
      prices_changed: true,
      lines: [
        {
          position: 0,
          product: { external_code: "SKU-1", name: "Juice" },
          quantity: 3,
          price_list: { external_code: "PL-1" },
          unit_price: "110.0000",
          line_sum: "330.0000",
          vat_rate: "23.00",
        },
      ],
      final_lines: [{ position: 0, product: { name: "Juice" }, quantity: 2, line_sum: "220.0000" }],
      transfer: { status: "sent" },
      // The connector is «None»: there is nothing to retry.
      can_retry: false,
    });
  });

  test("O-10, O-11: «Retry transfer» is offered with the webhook, never to the observer", async () => {
    const set = await h.app.inject({
      method: "PUT",
      url: `${ADMIN}/projects/${P}/order-connector`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
      payload: { connector: "webhook", webhook_url: "https://erp.example.com/orders" },
    });
    expect(set.statusCode, set.body).toBe(200);
    try {
      expect((await get(`orders/${ORDER.b}`)).json().can_retry).toBe(true);
      expect((await get(`orders/${ORDER.a}`, tokens.supervisor)).json().can_retry).toBe(true);
      expect((await get(`orders/${ORDER.b}`, tokens.observer)).json().can_retry).toBe(false);
      // The button's route: a new series of attempts; the card shows it.
      const retry = await post(`orders/${ORDER.b}/retry-transfer`, tokens.projectAdmin, {});
      expect(retry.statusCode).toBe(202);
      expect((await get(`orders/${ORDER.b}`)).json().transfer).toMatchObject({
        status: "pending",
        attempts: 0,
        error: null,
      });
      expect((await post(`orders/${ORDER.b}/retry-transfer`, tokens.observer, {})).statusCode).toBe(
        403,
      );
    } finally {
      await owner("DELETE FROM order_connector WHERE project_id = $1", [P]);
    }
  });

  test("another team's order is 404 for the supervisor; an unknown one is 404", async () => {
    expect((await get(`orders/${ORDER.b}`, tokens.supervisor)).statusCode).toBe(404);
    expect((await get(`orders/${ORDER.c}`, tokens.supervisor)).statusCode).toBe(200);
    expect((await get(`orders/${id(7, 99)}`)).statusCode).toBe(404);
  });

  test("an order of another project or another tenant by our projectId is 404", async () => {
    const OTHER_TENANT = id(8, 1);
    const OTHER_TENANT_PROJECT = id(8, 2);
    await owner("INSERT INTO tenant (id, name) VALUES ($1, 'Foreign')", [OTHER_TENANT]);
    await owner(
      `INSERT INTO project (id, tenant_id, name, timezone)
       VALUES ($1, $2, 'Foreign Sales', 'Europe/Warsaw')`,
      [OTHER_TENANT_PROJECT, OTHER_TENANT],
    );
    const foreign: string[] = [];
    for (const [n, tenant, project] of [
      [1, T, IDS.otherProject],
      [2, OTHER_TENANT, OTHER_TENANT_PROJECT],
    ] as const) {
      const [outlet, priceList, warehouse, counterparty, contract, order] = [1, 2, 3, 4, 5, 6].map(
        (k) => id(9, n * 16 + k),
      );
      await owner(
        `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
         VALUES ($1, $2, $3, 'F-1', 'Foreign shop', 'Europe/Warsaw')`,
        [outlet, tenant, project],
      );
      for (const [table, rowId] of [
        ["price_list", priceList],
        ["warehouse", warehouse],
        ["counterparty", counterparty],
      ] as const) {
        await owner(
          `INSERT INTO ${table} (id, tenant_id, project_id, external_code, name)
           VALUES ($1, $2, $3, 'F', 'Foreign')`,
          [rowId, tenant, project],
        );
      }
      await owner(
        `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                               counterparty_id, price_list_id, active)
         VALUES ($1, $2, $3, 'F-K', 'Foreign contract', $4, $5, $6, true)`,
        [contract, tenant, project, outlet, counterparty, priceList],
      );
      await owner(
        `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, contract_id,
           warehouse_id, price_list_id, delivery_date, currency, line_count, total_quantity,
           total_sum, total_vat, total_weight_kg, prices_changed, content_hash,
           created_on_device_at, accepted_at)
         VALUES ($1, $2, $3, 1, $4, $5, $6, $7, $8, '2026-11-14', 'PLN', 1, 1, 1, 0, 0, false, 'h',
           '2026-11-10T08:00:00Z', '2026-11-10T08:00:00Z')`,
        [order, tenant, project, USERS.twoProjects.id, outlet, contract, warehouse, priceList],
      );
      foreign.push(order as string);
    }
    for (const order of foreign) {
      expect((await get(`orders/${order}`)).statusCode).toBe(404);
      expect((await get(`orders/${order}`, tokens.platformAdmin)).statusCode).toBe(404);
      const retry = await post(`orders/${order}/retry-transfer`, tokens.projectAdmin, {});
      expect(retry.statusCode).toBe(404);
    }
  });

  test("the observer reads the card, with hidden names when the project hides them", async () => {
    await setHidden(true);
    try {
      const res = await get(`orders/${ORDER.a}`, tokens.observer);
      expect(res.statusCode).toBe(200);
      expect(res.json().author).toEqual({ id: W1, name: "Staff member" });
    } finally {
      await setHidden(false);
    }
  });
});

/** Runs a stored query as sfa_app with the context of the project, as the worker does. */
async function runAsWorker(q: { text: string; params: unknown[] }) {
  const client = new pg.Client({ connectionString: h.db.appUrl });
  await client.connect();
  try {
    await client.query("BEGIN READ ONLY");
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [T]);
    await client.query("SELECT set_config('app.project_id', $1, true)", [P]);
    const rows = (await client.query(q.text, q.params)).rows;
    await client.query("ROLLBACK");
    return rows as Record<string, unknown>[];
  } finally {
    await client.end();
  }
}

const exportOf = async (as: string, filter: Record<string, unknown>) => {
  const res = await post("exports", as, { kind: "orders", ...filter });
  expect(res.statusCode, res.body).toBe(202);
  const [row] = await query<{ job: ReportExportJob; kind: string; title: string }>(
    h.db.ownerUrl,
    "SELECT job, kind, title FROM report_export WHERE id = $1",
    [res.json().id],
  );
  if (row?.job.kind !== "excel") throw new Error("no excel job");
  await owner("UPDATE report_export SET status = 'failed', error = 'failed' WHERE id = $1", [
    res.json().id,
  ]);
  return { entry: res.json(), row, job: row.job };
};

describe("export to Excel", () => {
  test("O-11: the file has the orders of the list and their lines, by the same filter", async () => {
    const { entry, row, job } = await exportOf(tokens.projectAdmin, { outlet: "kiosk" });
    expect(entry).toMatchObject({
      kind: "orders",
      status: "queued",
      file_name: "Orders 2026-11-11.xlsx",
    });
    expect(row.kind).toBe("orders");
    expect(job.sheets.map((s) => s.name)).toEqual(["Orders", "Lines"]);
    const [orders, lines] = job.sheets as [ExportSheet, ExportSheet];
    const list = numbers((await get("orders", undefined, { outlet: "kiosk" })).json());
    expect((await runAsWorker(orders.query)).map((r) => r.c0)).toEqual(list);
    const lineRows = await runAsWorker(lines.query);
    expect(lineRows.map((r) => r.c0)).toEqual(list);
    const at = (field: string) => orders.columns.findIndex((c) => c.field === field);
    const first = (await runAsWorker(orders.query))[1] as Record<string, unknown>;
    expect(first[`c${at("order.user")}`]).toBe("noPassword");
    // The stored queries hold ids only: names are read when the worker runs them (ADR-0136 п. 5).
    const stored = JSON.stringify(job.sheets);
    for (const name of ["noPassword", "fieldWorker", "supervisor"])
      expect(stored).not.toContain(name);
    // A member renamed after the export was created is named as they are now.
    await owner(`UPDATE "user" SET name = 'Renamed' WHERE id = $1`, [W2]);
    try {
      const again = (await runAsWorker(orders.query))[1] as Record<string, unknown>;
      expect(again[`c${at("order.user")}`]).toBe("Renamed");
    } finally {
      await owner(`UPDATE "user" SET name = 'noPassword' WHERE id = $1`, [W2]);
    }
    expect(first[`c${at("outlet.name")}`]).toBe("Kiosk Two");
    expect(first[`c${at("order.counterparty")}`]).toBe("Chain LLC");
    // As the card shows it now (the retry above made it pending).
    const status = (await get(`orders/${ORDER.b}`)).json().transfer.status;
    expect(first[`c${at("order.transfer_status")}`]).toBe(status);
    expect(orders.columns[at("order.transfer_status")]?.options?.failed).toBe("Failed");
    expect(job.parameters).toEqual(
      expect.arrayContaining([
        ["Outlet", "kiosk"],
        ["Time zone", "Europe/Warsaw"],
      ]),
    );
  });

  test("the supervisor's file has their subtree only", async () => {
    const { job } = await exportOf(tokens.supervisor, {});
    const rows = await runAsWorker((job.sheets[0] as ExportSheet).query);
    expect(rows.map((r) => r.c0)).toEqual([3, 1]);
  });

  test("the observer exports; with hidden names — «Staff member» and no filter by a person", async () => {
    await setHidden(true);
    try {
      const { job } = await exportOf(tokens.observer, { from: "2026-11-01", to: "2026-11-30" });
      const sheet = job.sheets[0] as ExportSheet;
      const user = sheet.columns.findIndex((c) => c.field === "order.user");
      const rows = await runAsWorker(sheet.query);
      expect(rows.map((r) => r[`c${user}`])).toEqual([
        "Staff member",
        "Staff member",
        "Staff member",
      ]);
      const refused = await post("exports", tokens.observer, { kind: "orders", user_id: W1 });
      expect(refused.statusCode).toBe(400);
      expect(refused.json().message).toMatch(/^body\/user_id/);
    } finally {
      await setHidden(false);
    }
  });

  test("dates out of order and unknown fields are 400; another project is 404", async () => {
    expect(
      (
        await post("exports", tokens.projectAdmin, {
          kind: "orders",
          from: "2026-11-10",
          to: "2026-11-09",
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (await post("exports", tokens.projectAdmin, { kind: "orders", extra: 1 })).statusCode,
    ).toBe(400);
    const other = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${IDS.otherProject}/exports`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}` },
      payload: { kind: "orders" },
    });
    expect(other.statusCode).toBe(404);
  });
});
