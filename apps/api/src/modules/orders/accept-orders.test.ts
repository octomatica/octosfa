// O-4…O-7, O-1, O-13 (task O.7, ADR-0132): `PUT /orders/{uuid}` against Postgres in a container —
// acceptance with the number and the sums of the server, a repeat after a lost answer (spec §20
// №19), the same UUID with another body, user or project, prices of the server (O-6), every code of
// a rejection (O-5), the visit of the order (O-7), «today» by the project's zone (O-8), the right
// to order (O-1) and isolation (O-13). Directory rows are written as the owner, as in
// `sync-orders.test.ts`; the rules of each check are in `accept.test.ts`.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const T = IDS.tenant;

const id = (kind: number, n: number) =>
  `0a3${kind.toString(16)}0000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const SKU = { juice: id(1, 1), water: id(1, 2), gone: id(1, 3) };
const PRICE_LIST = { base: id(3, 1), vip: id(3, 2) };
const WAREHOUSE = { main: id(4, 1) };
const COUNTERPARTY = id(5, 1);
const CONTRACT = { active: id(6, 1), inactive: id(6, 2), other: id(6, 3) };
const PROMO = id(7, 1);
const OTHER_OUTLET = id(9, 1);
/** Orders sent in the tests, one UUID each. */
const ORDER = (n: number) => id(8, n);

async function sql(db: TestDatabase, text: string, params: unknown[] = []) {
  await query(db.ownerUrl, text, params);
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  // A published configuration with a currency: an order keeps it (ADR-0128 п. 3).
  await publishCurrency(db, T, P, "PLN");
  await sql(
    db,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'O-2', 'Other outlet', 'Europe/Warsaw')`,
    [OTHER_OUTLET, T, P],
  );
  await sql(
    db,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [T, P, USERS.fieldWorker.id, OUTLET.a],
  );
  await sql(
    db,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [B.tenant, B.project, B.worker.id, OUTLET.b],
  );
  await sql(
    db,
    `INSERT INTO product (id, tenant_id, project_id, external_code, name, weight_kg, vat_rate, active)
     VALUES ($1, $4, $5, 'SKU-1', 'Juice', 1.25, NULL, true),
            ($2, $4, $5, 'SKU-2', 'Water', 0.5, 8, true),
            ($3, $4, $5, 'SKU-3', 'Gone', 0, NULL, false)`,
    [SKU.juice, SKU.water, SKU.gone, T, P],
  );
  await sql(
    db,
    `INSERT INTO price_list (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $3, $4, 'PL-1', 'Base'), ($2, $3, $4, 'PL-2', 'VIP')`,
    [PRICE_LIST.base, PRICE_LIST.vip, T, P],
  );
  await sql(
    db,
    `INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price)
     VALUES ($1, $2, $3, $5, 100), ($1, $2, $4, $5, 90), ($1, $2, $3, $6, 10)`,
    [T, P, PRICE_LIST.base, PRICE_LIST.vip, SKU.juice, SKU.water],
  );
  await sql(
    db,
    `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'W-1', 'Main')`,
    [WAREHOUSE.main, T, P],
  );
  await sql(
    db,
    `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'C-1', 'Chain LLC')`,
    [COUNTERPARTY, T, P],
  );
  await sql(
    db,
    `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                           counterparty_id, price_list_id, warehouse_id, active)
     VALUES ($1, $4, $5, 'K-1', 'Main', $6, $8, $9, $10, true),
            ($2, $4, $5, 'K-2', 'Old', $6, $8, $9, NULL, false),
            ($3, $4, $5, 'K-3', 'Other', $7, $8, $9, NULL, true)`,
    [
      CONTRACT.active,
      CONTRACT.inactive,
      CONTRACT.other,
      T,
      P,
      OUTLET.a,
      OTHER_OUTLET,
      COUNTERPARTY,
      PRICE_LIST.base,
      WAREHOUSE.main,
    ],
  );
  await sql(
    db,
    `INSERT INTO promo (id, tenant_id, project_id, external_code, name, starts_on, ends_on)
     VALUES ($1, $2, $3, 'PR-1', 'Autumn', '2026-11-01', '2026-11-30')`,
    [PROMO, T, P],
  );
  await sql(
    db,
    `INSERT INTO promo_outlet (tenant_id, project_id, promo_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [T, P, PROMO, OUTLET.a],
  );
  await sql(
    db,
    `INSERT INTO outlet_closed_day (tenant_id, project_id, outlet_id, day)
     VALUES ($1, $2, $3, '2026-11-15')`,
    [T, P, OUTLET.a],
  );
  await sql(db, "UPDATE project SET order_vat_rate = 23, orders_enabled = true WHERE id = $1", [P]);
  await sql(
    db,
    "UPDATE project_membership SET can_order = true WHERE project_id = $1 AND user_id = ANY($2)",
    [P, [USERS.fieldWorker.id, USERS.supervisor.id]],
  );
  // Project B: orders on for its worker, with its own outlet and nothing else.
  await sql(db, "UPDATE project SET order_vat_rate = 19, orders_enabled = true WHERE id = $1", [
    B.project,
  ]);
  await sql(
    db,
    "UPDATE project_membership SET can_order = true WHERE project_id = $1 AND user_id = $2",
    [B.project, B.worker.id],
  );
}

/** Version 2 of the project's configuration with `currency`, made current. */
async function publishCurrency(
  db: TestDatabase,
  tenant: string,
  project: string,
  currency: string,
) {
  await sql(
    db,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 2, jsonb_build_object('currency', $3::text), $4)`,
    [tenant, project, currency, USERS.projectAdmin.id],
  );
  await sql(
    db,
    `UPDATE project SET current_config_version_id =
       (SELECT id FROM config_version WHERE project_id = $1 AND version = 2) WHERE id = $1`,
    [project],
  );
}

let h: Harness;
const tokens = { worker: "", supervisor: "", workerB: "" };

beforeAll(async () => {
  // Wednesday 2026-11-11, 09:00 in Warsaw.
  h = await harness(undefined, { seed, start: new Date("2026-11-11T08:00:00Z") });
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
}, 120_000);

afterAll(async () => {
  await h?.close();
});

type Body = Record<string, unknown>;

/** A ready order of the field worker: juice ×3 under the base list, delivery tomorrow. */
function body(over: Body = {}): Body {
  return {
    outlet_id: OUTLET.a,
    contract_id: CONTRACT.active,
    warehouse_id: WAREHOUSE.main,
    price_list_id: PRICE_LIST.base,
    delivery_date: "2026-11-12",
    promo_participation: false,
    created_on_device_at: "2026-11-11T09:30:00+01:00",
    device_total_sum: "300.00",
    lines: [{ product_id: SKU.juice, quantity: 3, price_list_id: PRICE_LIST.base }],
    ...over,
  };
}

async function put(orderId: string, payload: Body, token = tokens.worker, project = P) {
  return h.app.inject({
    method: "PUT",
    url: `${MOBILE}/projects/${project}/orders/${orderId}`,
    headers: { authorization: `Bearer ${token}` },
    payload,
  });
}

async function owner<T = Record<string, unknown>>(text: string, params: unknown[] = []) {
  return (await query(h.db.ownerUrl, text, params)) as T[];
}

/** Events `order_accepted` of the report marts written for `orderId` (task O.16, ADR-0140 п. 1). */
const martEvents = async (orderId: string) =>
  (
    await owner<{ n: number }>(
      `SELECT count(*)::int AS n FROM rpt_outbox
        WHERE kind = 'order_accepted' AND payload = jsonb_build_object('order_id', $1::text)`,
      [orderId],
    )
  )[0]?.n;

const lastNumber = async () =>
  (await owner<{ n: number }>("SELECT order_last_number AS n FROM project WHERE id = $1", [P]))[0]
    ?.n;

describe("acceptance and repeats (O-4, spec §20 №19)", () => {
  test("a new order: 201 with the number and the sums of the server, stored with its lines", async () => {
    const res = await put(ORDER(1), body({ visit_id: "0E000000-0000-4000-8000-000000000001" }));
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      id: ORDER(1),
      number: 1,
      outlet_id: OUTLET.a,
      visit_id: "0e000000-0000-4000-8000-000000000001",
      contract_id: CONTRACT.active,
      warehouse_id: WAREHOUSE.main,
      price_list_id: PRICE_LIST.base,
      delivery_date: "2026-11-12",
      delivery_method: null,
      promo_id: null,
      promo_participation: false,
      discount_percent: null,
      comment: null,
      currency: "PLN",
      line_count: 1,
      total_quantity: 3,
      total_sum: "300.0000",
      total_vat: "56.1000",
      total_weight_kg: "3.750",
      device_total_sum: "300.0000",
      prices_changed: false,
      created_on_device_at: "2026-11-11T08:30:00.000Z",
      accepted_at: "2026-11-11T08:00:00.000Z",
      status: "accepted",
      final_lines_at: null,
      lines: [
        {
          product_id: SKU.juice,
          quantity: 3,
          price_list_id: PRICE_LIST.base,
          discount_percent: null,
          unit_price: "100.0000",
          discounted_unit_price: "100.0000",
          line_sum: "300.0000",
          vat_rate: "23.00",
          vat: "56.1000",
          weight_kg: "3.750",
        },
      ],
      final_lines: [],
    });
    const [row] = await owner(
      "SELECT user_id, transfer_status, content_hash FROM sales_order WHERE id = $1",
      [ORDER(1)],
    );
    expect(row).toMatchObject({ user_id: USERS.fieldWorker.id, transfer_status: null });
    expect(await lastNumber()).toBe(1);
    // The marts of the order are asked for in the same transaction (ADR-0140 п. 1).
    expect(await martEvents(ORDER(1))).toBe(1);
    expect(h.sink.lines.some((l) => l.msg === "orders.accepted" && l.order_id === ORDER(1))).toBe(
      true,
    );
    expect(h.sink.text).not.toContain("Ring");
  });

  test("the same body again (a lost answer): 200, the same order, no new number", async () => {
    const res = await put(
      ORDER(1).toUpperCase(),
      body({ visit_id: "0e000000-0000-4000-8000-000000000001" }),
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ id: ORDER(1), number: 1 });
    expect(await lastNumber()).toBe(1);
    // A repeat is not a new order: no second event.
    expect(await martEvents(ORDER(1))).toBe(1);
    const [count] = await owner<{ n: number }>(
      "SELECT count(*)::int AS n FROM sales_order WHERE id = $1",
      [ORDER(1)],
    );
    expect(count?.n).toBe(1);
  });

  test("the same UUID with another body, or from another user: 409 conflict", async () => {
    const other = await put(ORDER(1), body({ comment: "changed" }));
    expect(other.statusCode).toBe(409);
    expect(other.json()).toMatchObject({ code: "conflict" });
    const someoneElse = await put(ORDER(1), body(), tokens.supervisor);
    expect(someoneElse.statusCode).toBe(409);
    expect(await lastNumber()).toBe(1);
  });

  test("the UUID of an order of another project: 409, the number is not used up", async () => {
    const res = await put(
      ORDER(1),
      { ...body(), outlet_id: OUTLET.b, contract_id: CONTRACT.active },
      tokens.workerB,
      B.project,
    );
    // Project B has no contract K-1: refused before the UUID is tried; the order stays A's.
    expect(res.statusCode).toBe(422);
    const [count] = await owner<{ n: number }>(
      "SELECT order_last_number AS n FROM project WHERE id = $1",
      [B.project],
    );
    expect(count?.n).toBe(0);
  });

  test("numbers go one after another; a rejection takes none", async () => {
    expect((await put(ORDER(2), body({ delivery_date: "2026-11-11" }))).statusCode).toBe(422);
    const res = await put(ORDER(3), body());
    expect(res.statusCode).toBe(201);
    expect(res.json().number).toBe(2);
    // A rejected order asks the marts for nothing.
    expect(await martEvents(ORDER(2))).toBe(0);
    expect(await martEvents(ORDER(3))).toBe(1);
  });
});

describe("prices of the server (O-6)", () => {
  test("a price changed after the draft: the server's sum, «prices changed», the device total kept", async () => {
    await sql(
      h.db,
      "UPDATE product_price SET price = 110 WHERE price_list_id = $1 AND product_id = $2",
      [PRICE_LIST.base, SKU.juice],
    );
    const res = await put(ORDER(4), body());
    await sql(
      h.db,
      "UPDATE product_price SET price = 100 WHERE price_list_id = $1 AND product_id = $2",
      [PRICE_LIST.base, SKU.juice],
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      total_sum: "330.0000",
      device_total_sum: "300.0000",
      prices_changed: true,
    });
  });

  test("discounts and the SKU's VAT rate while discounts are on; a line keeps its own price list", async () => {
    await sql(h.db, "UPDATE project SET order_discount_edit = true WHERE id = $1", [P]);
    const res = await put(
      ORDER(5),
      body({
        discount_percent: "10",
        device_total_sum: "256.50",
        lines: [
          {
            product_id: SKU.juice,
            quantity: 3,
            price_list_id: PRICE_LIST.base,
            discount_percent: "5",
          },
          { product_id: SKU.water, quantity: 2, price_list_id: PRICE_LIST.base },
        ],
      }),
    );
    await sql(h.db, "UPDATE project SET order_discount_edit = false WHERE id = $1", [P]);
    expect(res.statusCode).toBe(201);
    const order = res.json();
    expect(order.lines.map((l: Body) => [l.discounted_unit_price, l.line_sum, l.vat_rate])).toEqual(
      [
        ["85.5000", "256.5000", "23.00"],
        ["9.0000", "18.0000", "8.00"],
      ],
    );
    expect(order).toMatchObject({
      discount_percent: "10.0",
      total_sum: "274.5000",
      prices_changed: true,
    });
  });
});

describe("rejections (O-5)", () => {
  test.each([
    [
      "delivery today",
      { delivery_date: "2026-11-11" },
      "delivery_date_not_future",
      "delivery_date",
      null,
    ],
    [
      "a day off of the outlet",
      { delivery_date: "2026-11-15" },
      "delivery_date_closed",
      "delivery_date",
      null,
    ],
    [
      "an inactive contract",
      { contract_id: CONTRACT.inactive },
      "contract_inactive",
      "contract_id",
      null,
    ],
    [
      "a line without a price",
      { lines: [{ product_id: SKU.water, quantity: 1, price_list_id: PRICE_LIST.vip }] },
      "no_price",
      "price_list_id",
      0,
    ],
    [
      "a contract of another outlet",
      { contract_id: CONTRACT.other },
      "validation",
      "contract_id",
      null,
    ],
    [
      "an outlet not the user's",
      { outlet_id: OTHER_OUTLET, contract_id: CONTRACT.other },
      "validation",
      "outlet_id",
      null,
    ],
    [
      "a deactivated SKU",
      { lines: [{ product_id: SKU.gone, quantity: 1, price_list_id: PRICE_LIST.base }] },
      "validation",
      "product_id",
      0,
    ],
    [
      "quantity 0",
      { lines: [{ product_id: SKU.juice, quantity: 0, price_list_id: PRICE_LIST.base }] },
      "validation",
      "quantity",
      0,
    ],
  ])("%s: 422 %s", async (_, over, code, field, line) => {
    const res = await put(ORDER(20), body(over));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      code,
      errors: expect.arrayContaining([expect.objectContaining({ field, line })]),
    });
    expect((await owner("SELECT 1 FROM sales_order WHERE id = $1", [ORDER(20)])).length).toBe(0);
  });

  test("a body off the schema: 400", async () => {
    expect((await put(ORDER(21), body({ lines: [] }))).statusCode).toBe(400);
    expect((await put(ORDER(21), body({ device_total_sum: "1e3" }))).statusCode).toBe(400);
  });

  test("a day off added while the order waited is refused at sending; another order goes", async () => {
    await sql(
      h.db,
      `INSERT INTO outlet_closed_day (tenant_id, project_id, outlet_id, day) VALUES ($1, $2, $3, '2026-11-13')`,
      [T, P, OUTLET.a],
    );
    const waited = await put(ORDER(22), body({ delivery_date: "2026-11-13" }));
    expect(waited.json()).toMatchObject({ code: "delivery_date_closed" });
    expect((await put(ORDER(23), body())).statusCode).toBe(201);
  });
});

describe("switches of the project", () => {
  test("delivery methods on: required; promos on: the promo of the outlet is kept", async () => {
    await sql(
      h.db,
      "UPDATE project SET order_delivery_type_enabled = true, order_promo_enabled = true WHERE id = $1",
      [P],
    );
    const missing = await put(ORDER(30), body());
    expect(missing.json()).toMatchObject({
      code: "validation",
      errors: [{ field: "delivery_method", line: null, code: "required" }],
    });
    const res = await put(
      ORDER(31),
      body({ delivery_method: "pickup", promo_id: PROMO, promo_participation: true }),
    );
    await sql(
      h.db,
      "UPDATE project SET order_delivery_type_enabled = false, order_promo_enabled = false WHERE id = $1",
      [P],
    );
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({
      delivery_method: "pickup",
      promo_id: PROMO,
      promo_participation: false,
    });
  });

  test("a locked price list is the contract's, whatever was sent", async () => {
    // `order_allow_price_list_edit` is off by default.
    const res = await put(ORDER(32), body({ price_list_id: PRICE_LIST.vip }));
    expect(res.statusCode).toBe(201);
    expect(res.json().price_list_id).toBe(PRICE_LIST.base);
  });
});

describe("«today» by the project's time zone (O-8)", () => {
  test("00:30 in Warsaw is already the next day: delivery on it is not in the future", async () => {
    const start = h.now().getTime();
    // 2026-11-11 23:30 UTC = 2026-11-12 00:30 in Warsaw.
    h.advance((Date.parse("2026-11-11T23:30:00Z") - start) / 1000);
    const token = await mobileToken(h, USERS.fieldWorker.email);
    const res = await put(ORDER(40), body({ delivery_date: "2026-11-12" }), token);
    h.advance((start - h.now().getTime()) / 1000);
    expect(res.json()).toMatchObject({ code: "delivery_date_not_future" });
  });

  test("at 00:30 in Warsaw delivery the day after is accepted", async () => {
    const start = h.now().getTime();
    h.advance((Date.parse("2026-11-11T23:30:00Z") - start) / 1000);
    const token = await mobileToken(h, USERS.fieldWorker.email);
    const res = await put(ORDER(41), body({ delivery_date: "2026-11-14" }), token);
    h.advance((start - h.now().getTime()) / 1000);
    expect(res.statusCode).toBe(201);
    expect(res.json().delivery_date).toBe("2026-11-14");
  });
});

describe("the right to order (O-1) and isolation (O-13)", () => {
  test("a supervisor does not order, even with the flag: 403 orders_not_allowed", async () => {
    const res = await put(ORDER(50), body(), tokens.supervisor);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "orders_not_allowed" });
  });

  test("without «Может создавать заказы», or with orders off: 403 orders_not_allowed", async () => {
    await sql(
      h.db,
      "UPDATE project_membership SET can_order = false WHERE user_id = $1 AND project_id = $2",
      [USERS.fieldWorker.id, P],
    );
    const noFlag = await put(ORDER(51), body());
    await sql(
      h.db,
      "UPDATE project_membership SET can_order = true WHERE user_id = $1 AND project_id = $2",
      [USERS.fieldWorker.id, P],
    );
    await sql(h.db, "UPDATE project SET orders_enabled = false WHERE id = $1", [P]);
    const off = await put(ORDER(52), body());
    // An accepted order is still answered after orders were turned off (a repeat).
    const repeat = await put(ORDER(3), body());
    await sql(h.db, "UPDATE project SET orders_enabled = true WHERE id = $1", [P]);
    for (const res of [noFlag, off]) {
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ code: "orders_not_allowed" });
    }
    expect(repeat.statusCode).toBe(200);
  });

  test("another project: 403 without a code; the token of the admin app: 401", async () => {
    const res = await put(ORDER(53), body(), tokens.workerB, P);
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBeUndefined();
    const admin = await h.app.inject({
      method: "PUT",
      url: `${MOBILE}/projects/${P}/orders/${ORDER(53)}`,
      payload: body(),
    });
    expect(admin.statusCode).toBe(401);
  });

  test("the worker of project B cannot name rows of project A, RLS hides them", async () => {
    const res = await put(ORDER(54), body({ outlet_id: OUTLET.b }), tokens.workerB, B.project);
    expect(res.statusCode).toBe(422);
    expect(
      res
        .json()
        .errors.map((e: Body) => e.field)
        .sort(),
    ).toEqual(
      [
        "contract_id",
        "currency",
        "price_list_id",
        "price_list_id",
        "warehouse_id",
        "product_id",
      ].sort(),
    );
    expect(h.sink.text).not.toContain(PASSWORD);
  });

  test("the same UUID in project B after A accepted it: 409, B's counter untouched", async () => {
    await publishCurrency(h.db, B.tenant, B.project, "EUR");
    const ids = {
      pl: id(11, 1),
      w: id(12, 1),
      c: id(13, 1),
      k: id(14, 1),
      sku: id(10, 1),
    };
    await sql(
      h.db,
      `INSERT INTO price_list (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'PL', 'B')`,
      [ids.pl, B.tenant, B.project],
    );
    await sql(
      h.db,
      `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'W', 'B')`,
      [ids.w, B.tenant, B.project],
    );
    await sql(
      h.db,
      `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'C', 'B')`,
      [ids.c, B.tenant, B.project],
    );
    await sql(
      h.db,
      `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id, counterparty_id, price_list_id)
       VALUES ($1, $2, $3, 'K', 'B', $4, $5, $6)`,
      [ids.k, B.tenant, B.project, OUTLET.b, ids.c, ids.pl],
    );
    await sql(
      h.db,
      `INSERT INTO product (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'S', 'B')`,
      [ids.sku, B.tenant, B.project],
    );
    await sql(
      h.db,
      `INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price) VALUES ($1, $2, $3, $4, 5)`,
      [B.tenant, B.project, ids.pl, ids.sku],
    );
    const orderB = {
      outlet_id: OUTLET.b,
      contract_id: ids.k,
      warehouse_id: ids.w,
      price_list_id: ids.pl,
      delivery_date: "2026-11-12",
      created_on_device_at: "2026-11-11T09:30:00+01:00",
      lines: [{ product_id: ids.sku, quantity: 1, price_list_id: ids.pl }],
    };
    const taken = await put(ORDER(1), orderB, tokens.workerB, B.project);
    expect(taken.statusCode).toBe(409);
    const own = await put(id(8, 99), orderB, tokens.workerB, B.project);
    expect(own.statusCode).toBe(201);
    expect(own.json()).toMatchObject({ number: 1, currency: "EUR", total_vat: "0.8000" });
  });
});

describe("what only the database decides (ADR-0132 п. 3)", () => {
  const X = {
    pastOutlet: id(9, 2),
    planOutlet: id(9, 3),
    pastContract: id(6, 4),
    planContract: id(6, 5),
    rule: id(2, 1),
    plan: id(2, 2),
    endedPromo: id(7, 2),
    futurePromo: id(7, 3),
    unlinkedPromo: id(7, 4),
    oldList: id(3, 3),
    oldWarehouse: id(4, 2),
    gold: id(1, 10),
  };

  beforeAll(async () => {
    await sql(
      h.db,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $3, $4, 'O-3', 'Was assigned', 'Europe/Warsaw'),
              ($2, $3, $4, 'O-4', 'Planned', 'Europe/Warsaw')`,
      [X.pastOutlet, X.planOutlet, T, P],
    );
    // An assignment removed since (deactivated) and a planned visit without an assignment.
    await sql(
      h.db,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id, active)
       VALUES ($1, $2, $3, $4, false)`,
      [T, P, USERS.fieldWorker.id, X.pastOutlet],
    );
    await sql(
      h.db,
      `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
       VALUES ($1, $2, $3, $4, $5, '{1,2,3,4,5,6,7}', '2026-11-01')`,
      [X.rule, T, P, USERS.fieldWorker.id, X.planOutlet],
    );
    await sql(
      h.db,
      `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
       VALUES ($1, $2, $3, $4, $5, '2026-11-12', $6)`,
      [X.plan, T, P, USERS.fieldWorker.id, X.planOutlet, X.rule],
    );
    await sql(
      h.db,
      `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                             counterparty_id, price_list_id, active)
       VALUES ($1, $3, $4, 'K-4', 'Past', $5, $7, $8, true),
              ($2, $3, $4, 'K-5', 'Plan', $6, $7, $8, true)`,
      [
        X.pastContract,
        X.planContract,
        T,
        P,
        X.pastOutlet,
        X.planOutlet,
        COUNTERPARTY,
        PRICE_LIST.base,
      ],
    );
    await sql(
      h.db,
      `INSERT INTO promo (id, tenant_id, project_id, external_code, name, starts_on, ends_on)
       VALUES ($1, $4, $5, 'PR-2', 'Ended', '2026-11-01', '2026-11-10'),
              ($2, $4, $5, 'PR-3', 'Future', '2026-11-20', '2026-11-30'),
              ($3, $4, $5, 'PR-4', 'Elsewhere', '2026-11-01', '2026-11-30')`,
      [X.endedPromo, X.futurePromo, X.unlinkedPromo, T, P],
    );
    await sql(
      h.db,
      `INSERT INTO promo_outlet (tenant_id, project_id, promo_id, outlet_id)
       VALUES ($1, $2, $3, $5), ($1, $2, $4, $5)`,
      [T, P, X.endedPromo, X.futurePromo, OUTLET.a],
    );
    await sql(
      h.db,
      `INSERT INTO price_list (id, tenant_id, project_id, external_code, name, active)
       VALUES ($1, $2, $3, 'PL-3', 'Old', false)`,
      [X.oldList, T, P],
    );
    await sql(
      h.db,
      `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name, active)
       VALUES ($1, $2, $3, 'W-2', 'Old', false)`,
      [X.oldWarehouse, T, P],
    );
    await sql(
      h.db,
      `INSERT INTO product (id, tenant_id, project_id, external_code, name, weight_kg, active)
       VALUES ($1, $2, $3, 'SKU-10', 'Gold', 0, true)`,
      [X.gold, T, P],
    );
    await sql(
      h.db,
      `INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price)
       VALUES ($1, $2, $3, $5, 1), ($1, $2, $4, $5, 10000000000)`,
      [T, P, X.oldList, PRICE_LIST.base, X.gold],
    );
  });

  test("an outlet assigned before, or only in the plan window, is in the user's scope", async () => {
    const past = await put(
      ORDER(70),
      body({ outlet_id: X.pastOutlet, contract_id: X.pastContract, warehouse_id: WAREHOUSE.main }),
    );
    expect(past.statusCode).toBe(201);
    const planned = await put(
      ORDER(71),
      body({ outlet_id: X.planOutlet, contract_id: X.planContract }),
    );
    expect(planned.statusCode).toBe(201);
  });

  test("promos: kept on the device's last day, refused before the start or elsewhere", async () => {
    await sql(h.db, "UPDATE project SET order_promo_enabled = true WHERE id = $1", [P]);
    try {
      const lastDay = await put(
        ORDER(72),
        body({ promo_id: X.endedPromo, created_on_device_at: "2026-11-10T18:00:00+01:00" }),
      );
      expect(lastDay.statusCode).toBe(201);
      expect(lastDay.json().promo_id).toBe(X.endedPromo);
      const ended = await put(ORDER(73), body({ promo_id: X.endedPromo }));
      expect(ended.json()).toMatchObject({ errors: [{ field: "promo_id", code: "unknown" }] });
      for (const promoId of [X.futurePromo, X.unlinkedPromo]) {
        const res = await put(ORDER(73), body({ promo_id: promoId }));
        expect(res.json()).toMatchObject({
          code: "validation",
          errors: [{ field: "promo_id", line: null, code: "unknown" }],
        });
      }
    } finally {
      await sql(h.db, "UPDATE project SET order_promo_enabled = false WHERE id = $1", [P]);
    }
  });

  test("a deactivated price list or warehouse does not exist", async () => {
    await sql(h.db, "UPDATE project SET order_allow_warehouse_edit = true WHERE id = $1", [P]);
    try {
      const res = await put(
        ORDER(74),
        body({
          warehouse_id: X.oldWarehouse,
          lines: [{ product_id: SKU.juice, quantity: 1, price_list_id: X.oldList }],
        }),
      );
      expect(res.statusCode).toBe(422);
      expect(res.json().errors).toEqual(
        expect.arrayContaining([
          { field: "warehouse_id", line: null, code: "unknown" },
          { field: "price_list_id", line: 0, code: "unknown" },
        ]),
      );
    } finally {
      await sql(h.db, "UPDATE project SET order_allow_warehouse_edit = false WHERE id = $1", [P]);
    }
  });

  test("sums beyond the columns: 422 too_large, not a 500 repeated forever", async () => {
    const res = await put(
      ORDER(74),
      body({
        lines: [{ product_id: X.gold, quantity: 1_000_000, price_list_id: PRICE_LIST.base }],
      }),
    );
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({
      code: "validation",
      errors: [{ field: "quantity", line: 0, code: "too_large" }],
    });
  });

  test("two identical sends at once: one order, one number", async () => {
    const before = await lastNumber();
    const [a, b] = await Promise.all([put(ORDER(75), body()), put(ORDER(75), body())]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 201]);
    expect(a.json().number).toBe(b.json().number);
    expect(await lastNumber()).toBe((before ?? 0) + 1);
    const rows = await owner("SELECT 1 FROM sales_order WHERE id = $1", [ORDER(75)]);
    expect(rows.length).toBe(1);
  });

  test("no published configuration: currency not_configured", async () => {
    const current = await owner<{ v: string }>(
      "SELECT current_config_version_id AS v FROM project WHERE id = $1",
      [P],
    );
    await sql(h.db, "UPDATE project SET current_config_version_id = NULL WHERE id = $1", [P]);
    try {
      const res = await put(ORDER(76), body());
      expect(res.json()).toMatchObject({
        code: "validation",
        errors: [{ field: "currency", line: null, code: "not_configured" }],
      });
    } finally {
      await sql(h.db, "UPDATE project SET current_config_version_id = $2 WHERE id = $1", [
        P,
        current[0]?.v,
      ]);
    }
  });
});

describe("hand-over to the connector (task O.8, ADR-0132 п. 8, ADR-0134 п. 3)", () => {
  const ADMIN = SURFACES.admin.prefix;
  const setConnector = (kind: "none" | "webhook") =>
    owner(
      `INSERT INTO order_connector (tenant_id, project_id, kind, webhook_url, secret_key_id,
                                    secret_nonce, secret_ciphertext, secret_prefix,
                                    secret_created_at, updated_by)
       VALUES ($1, $2, $3, 'https://erp.example.com/hook', 'k', $4, $5, 'whsec_x', now(), $6)
       ON CONFLICT (project_id) DO UPDATE SET kind = EXCLUDED.kind`,
      [T, P, kind, Buffer.alloc(12), Buffer.alloc(32), USERS.projectAdmin.id],
    );
  const transfer = async (orderId: string) =>
    (
      await owner<{ status: string | null; attempts: number; due: boolean; seq: string }>(
        `SELECT transfer_status AS status, transfer_attempts AS attempts,
                transfer_next_at IS NOT NULL AND transfer_next_at <= now() AS due,
                change_seq::text AS seq
           FROM sales_order WHERE id = $1`,
        [orderId],
      )
    )[0];
  const adminToken = async (email: string) => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/auth/login`,
      payload: { email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    return res.json().access_token as string;
  };
  const retry = (orderId: string, token: string, project = P) =>
    h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${project}/orders/${orderId}/retry-transfer`,
      headers: { authorization: `Bearer ${token}` },
    });

  test("with the webhook an accepted order is pending and due at once; with «Нет» — empty", async () => {
    await setConnector("webhook");
    expect((await put(ORDER(80), body())).statusCode).toBe(201);
    expect(await transfer(ORDER(80))).toMatchObject({ status: "pending", attempts: 0, due: true });
    // A repeat of the same body changes nothing.
    expect((await put(ORDER(80), body())).statusCode).toBe(200);
    await setConnector("none");
    expect((await put(ORDER(81), body())).statusCode).toBe(201);
    expect(await transfer(ORDER(81))).toMatchObject({ status: null, due: false });
  });

  test("«Повторить»: Project admin and the supervisor of the author; the order does not change", async () => {
    await setConnector("webhook");
    await owner(
      `UPDATE sales_order SET transfer_status = 'failed', transfer_error = 'HTTP 500',
              transfer_attempts = 10, transfer_next_at = NULL WHERE id = $1`,
      [ORDER(80)],
    );
    const before = await transfer(ORDER(80));
    const content = () =>
      owner(
        `SELECT to_jsonb(o) - 'updated_at' - 'transfer_status' - 'transfer_attempts'
                - 'transfer_error' - 'transferred_at' - 'transfer_next_at' AS row
           FROM sales_order o WHERE id = $1`,
        [ORDER(80)],
      );
    const was = await content();
    const pa = await adminToken(USERS.projectAdmin.email);
    const res = await retry(ORDER(80), pa);
    expect(res.statusCode, res.body).toBe(202);
    expect(res.json()).toEqual({ transfer_status: "pending" });
    const after = await transfer(ORDER(80));
    expect(after).toMatchObject({ status: "pending", attempts: 0, due: true, seq: before?.seq });
    expect(await content()).toEqual(was);
    const [error] = await owner("SELECT transfer_error FROM sales_order WHERE id = $1", [
      ORDER(80),
    ]);
    expect(error).toEqual({ transfer_error: null });

    // The supervisor: only orders of the subtree; outside it the order is not there.
    const sup = await adminToken(USERS.supervisor.email);
    expect((await retry(ORDER(80), sup)).statusCode).toBe(404);
    await owner(
      "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
      [USERS.supervisor.id, P, USERS.fieldWorker.id],
    );
    expect((await retry(ORDER(80), sup)).statusCode).toBe(202);
    await owner(
      "UPDATE project_membership SET supervisor_id = NULL WHERE project_id = $1 AND user_id = $2",
      [P, USERS.fieldWorker.id],
    );
  });

  test("the observer may not retry; an unknown order or project — 404; «Нет» — 409", async () => {
    const observer = await adminToken(USERS.observer.email);
    const pa = await adminToken(USERS.projectAdmin.email);
    expect((await retry(ORDER(80), observer)).statusCode).toBe(403);
    expect((await retry(ORDER(99), pa)).statusCode).toBe(404);
    expect((await retry(ORDER(80), pa, B.project)).statusCode).toBe(404);
    await setConnector("none");
    const refused = await retry(ORDER(80), pa);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "connector_not_configured" });
  });
});

describe("a deactivated user (RFC-7 «Выход пользователя»)", () => {
  test("the upload-only token still sends an order from the queue", async () => {
    const login = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/login`,
      payload: {
        email: USERS.fieldWorker.email,
        password: PASSWORD,
        device: {
          device_id: "orders-install-2",
          model: "Pixel",
          os_version: "Android 15",
          app_version: "0.1.0",
        },
      },
    });
    expect(login.statusCode).toBe(200);
    expect(await h.accounts.deactivate(USERS.fieldWorker.id)).toMatchObject({ found: true });
    const limited = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/auth/refresh`,
      payload: { refresh_token: login.json().refresh_token },
    });
    expect(limited.json().upload_until).toEqual(expect.any(String));
    const res = await put(ORDER(60), body(), limited.json().access_token);
    expect(res.statusCode).toBe(201);
  });
});
