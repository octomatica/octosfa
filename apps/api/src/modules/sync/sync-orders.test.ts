// O-1, O-13 (task O.6, ADR-0131): the order streams of the mobile pull against Postgres in a
// container — orders off by default and for a user without «Может создавать заказы» or a
// supervisor, `scope_changed` when that changes, the directories of the project, the order data of
// the user's own outlets (one number shared by outlets is never split between pages), the user's
// orders for 90 days, the order settings, the new fields of SKU and outlets, isolation and RLS.
// Directory rows are written as the owner (the trigger gives `change_seq`); how imports write them
// is tested in `orders`.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { ordersSince, syncOrders } from "../orders/index.ts";
import { PAGE_SIZE } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const T = IDS.tenant;

/** Ids of project A: `0a2…` with a running number, readable in failures. */
const id = (kind: number, n: number) =>
  `0a2${kind.toString(16)}0000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
const SKU = { juice: id(1, 1), water: id(1, 2) };
const GROUP = { drinks: id(2, 1), juices: id(2, 2) };
const PRICE_LIST = { base: id(3, 1), vip: id(3, 2) };
const WAREHOUSE = { main: id(4, 1), second: id(4, 2) };
const COUNTERPARTY = { chain: id(5, 1) };
const CONTRACT = { a1: id(6, 1), a2: id(6, 2), other: id(6, 3) };
const PROMO = { now: id(7, 1), ended: id(7, 2) };
const ORDER = { recent: id(8, 1), old: id(8, 2), supervisor: id(8, 3) };
/** An outlet of project A not assigned to the field worker. */
const OTHER_OUTLET = id(9, 1);
/** An outlet in the field worker's scope through the plan alone. */
const PLAN_OUTLET = id(9, 2);
const PLAN_RULE = id(9, 3);
/** Outlets assigned to the field worker for the paging of shared numbers. */
const MANY = PAGE_SIZE + 100;

/** All seven order streams from the beginning, or from `cursors`. */
const ORDER_STREAMS = [
  "product_groups",
  "price_lists",
  "prices",
  "warehouses",
  "stock",
  "outlet_order_data",
  "orders",
] as const;
type OrderStream = (typeof ORDER_STREAMS)[number];

async function sql(db: TestDatabase, text: string, params: unknown[] = []) {
  await query(db.ownerUrl, text, params);
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  await sql(
    db,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone, public_name)
     VALUES ($1, $2, $3, 'O-2', 'Other outlet', 'Europe/Warsaw', NULL)`,
    [OTHER_OUTLET, T, P],
  );
  await sql(db, "UPDATE outlet SET public_name = 'Shop «A»' WHERE id = $1", [OUTLET.a]);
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
    `INSERT INTO product (id, tenant_id, project_id, external_code, name, weight_kg, vat_rate)
     VALUES ($1, $3, $4, 'SKU-1', 'Juice', 1.25, 10), ($2, $3, $4, 'SKU-2', 'Water', 0.5, NULL)`,
    [SKU.juice, SKU.water, T, P],
  );
  await sql(
    db,
    `INSERT INTO product_group (id, tenant_id, project_id, external_code, name, parent_id, sort_index)
     VALUES ($1, $3, $4, 'G-1', 'Drinks', NULL, 1), ($2, $3, $4, 'G-2', 'Juices', $1, NULL)`,
    [GROUP.drinks, GROUP.juices, T, P],
  );
  await sql(
    db,
    `INSERT INTO product_group_member (tenant_id, project_id, group_id, product_id)
     VALUES ($1, $2, $3, $5), ($1, $2, $3, $6), ($1, $2, $4, $5)`,
    [T, P, GROUP.drinks, GROUP.juices, SKU.juice, SKU.water],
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
     VALUES ($1, $2, $3, $5, 100), ($1, $2, $4, $5, 90.5)`,
    [T, P, PRICE_LIST.base, PRICE_LIST.vip, SKU.juice],
  );
  await sql(
    db,
    `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $3, $4, 'W-1', 'Main'), ($2, $3, $4, 'W-2', 'Second')`,
    [WAREHOUSE.main, WAREHOUSE.second, T, P],
  );
  await sql(
    db,
    `INSERT INTO stock (tenant_id, project_id, warehouse_id, product_id, quantity)
     VALUES ($1, $2, $3, $4, 12)`,
    [T, P, WAREHOUSE.main, SKU.juice],
  );
  await sql(
    db,
    `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'C-1', 'Chain LLC')`,
    [COUNTERPARTY.chain, T, P],
  );
  await sql(
    db,
    `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id,
                           counterparty_id, price_list_id, warehouse_id, active)
     VALUES ($1, $4, $5, 'K-1', 'beta', $6, $8, $9, $10, true),
            ($2, $4, $5, 'K-2', 'Alpha', $6, $8, $9, NULL, false),
            ($3, $4, $5, 'K-3', 'Other', $7, $8, $9, NULL, true)`,
    [
      CONTRACT.a1,
      CONTRACT.a2,
      CONTRACT.other,
      T,
      P,
      OUTLET.a,
      OTHER_OUTLET,
      COUNTERPARTY.chain,
      PRICE_LIST.base,
      WAREHOUSE.main,
    ],
  );
  await sql(
    db,
    `INSERT INTO contract_price_rule (tenant_id, project_id, contract_id, product_id, group_id,
                                      price_list_id, active)
     VALUES ($1, $2, $3, $4, NULL, $6, true), ($1, $2, $3, NULL, $5, $6, true),
            ($1, $2, $3, $7, NULL, $6, false)`,
    [T, P, CONTRACT.a1, SKU.juice, GROUP.drinks, PRICE_LIST.vip, SKU.water],
  );
  await sql(
    db,
    `INSERT INTO promo (id, tenant_id, project_id, external_code, name, starts_on, ends_on)
     VALUES ($1, $3, $4, 'PR-1', 'Autumn', '2026-11-01', '2026-11-30'),
            ($2, $3, $4, 'PR-2', 'Summer', '2026-06-01', '2026-11-09')`,
    [PROMO.now, PROMO.ended, T, P],
  );
  await sql(
    db,
    `INSERT INTO promo_outlet (tenant_id, project_id, promo_id, outlet_id)
     VALUES ($1, $2, $3, $5), ($1, $2, $4, $5)`,
    [T, P, PROMO.now, PROMO.ended, OUTLET.a],
  );
  await sql(
    db,
    `INSERT INTO outlet_closed_day (tenant_id, project_id, outlet_id, day)
     VALUES ($1, $2, $3, '2026-11-09'), ($1, $2, $3, '2026-11-15'), ($1, $2, $3, '2026-11-10')`,
    [T, P, OUTLET.a],
  );
  // Orders: one recent with a line and a final line, one older than 90 days, one of the supervisor.
  await order(db, ORDER.recent, 1, USERS.fieldWorker.id, "2026-11-05T10:00:00Z");
  await order(db, ORDER.old, 2, USERS.fieldWorker.id, "2026-08-01T10:00:00Z");
  // Later than the worker's, with another contract and warehouse: not the worker's «last».
  await order(db, ORDER.supervisor, 3, USERS.supervisor.id, "2026-11-06T10:00:00Z", {
    contract: CONTRACT.a2,
    warehouse: WAREHOUSE.second,
  });
  await sql(db, "UPDATE project SET order_last_number = 3 WHERE id = $1", [P]);
  await sql(
    db,
    `INSERT INTO sales_order_final_line (tenant_id, project_id, order_id, position, product_id,
                                         quantity, discount_percent, unit_price, line_sum, vat, weight_kg)
     VALUES ($1, $2, $3, 0, $4, 2, NULL, 95, 190, 17.27, 2.5)`,
    [T, P, ORDER.recent, SKU.juice],
  );
  await sql(db, "UPDATE sales_order SET final_lines_at = '2026-11-06T09:00:00Z' WHERE id = $1", [
    ORDER.recent,
  ]);
}

async function order(
  db: TestDatabase,
  orderId: string,
  n: number,
  user: string,
  at: string,
  of: { contract: string; warehouse: string } = {
    contract: CONTRACT.a1,
    warehouse: WAREHOUSE.main,
  },
) {
  await sql(
    db,
    `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, visit_id,
                              contract_id, warehouse_id, price_list_id, delivery_date,
                              delivery_method, promo_id, promo_participation, discount_percent,
                              comment, currency, line_count, total_quantity, total_sum, total_vat,
                              total_weight_kg, device_total_sum, prices_changed, content_hash,
                              created_on_device_at, accepted_at)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, $7, $8, $9, '2026-11-12', 'shipment', $10, false, 5,
             'Ring twice', 'PLN', 1, 3, 285, 25.91, 3.75, 300, true, 'h', $11::timestamptz - interval '1 hour', $11)`,
    [orderId, T, P, n, user, OUTLET.a, of.contract, of.warehouse, PRICE_LIST.base, PROMO.now, at],
  );
  await sql(
    db,
    `INSERT INTO sales_order_line (tenant_id, project_id, order_id, position, product_id, quantity,
                                   price_list_id, discount_percent, unit_price,
                                   discounted_unit_price, line_sum, vat_rate, vat, weight_kg)
     VALUES ($1, $2, $3, 0, $4, 3, $5, NULL, 100, 95, 285, 10, 25.91, 3.75)`,
    [T, P, orderId, SKU.juice, PRICE_LIST.base],
  );
}

let h: Harness;
const tokens = { worker: "", supervisor: "", workerB: "" };

beforeAll(async () => {
  // Wednesday 2026-11-11, 09:00 in Warsaw: «yesterday» of the project is 2026-11-10.
  h = await harness(undefined, { seed, start: new Date("2026-11-11T08:00:00Z") });
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
}, 120_000);

afterAll(async () => {
  await h?.close();
});

interface Page<R = Record<string, unknown>> {
  records: R[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

type Cursors = Partial<Record<OrderStream | "products" | "outlets", string | null>>;

async function pull(cursors: Cursors, token = tokens.worker, project = P) {
  const streams = Object.fromEntries(Object.entries(cursors).map(([k, c]) => [k, { cursor: c }]));
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: { streams },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  return {
    settings: body.settings,
    streams: body.streams as Record<string, Page>,
  };
}

const fromStart = (): Cursors => Object.fromEntries(ORDER_STREAMS.map((s) => [s, null]));

/** Every page of `stream` from `cursor` on; the records and the last cursor. */
async function pullAll(stream: OrderStream, cursor: string | null = null, token = tokens.worker) {
  const records: Record<string, unknown>[] = [];
  const pages: Page[] = [];
  let next = cursor;
  for (;;) {
    const page = (await pull({ [stream]: next }, token)).streams[stream] as Page;
    pages.push(page);
    records.push(...page.records);
    next = page.next_cursor;
    if (!page.has_more) return { records, pages, cursor: next };
  }
}

async function setOrders(on: boolean) {
  await sql(h.db, "UPDATE project SET order_vat_rate = 20, orders_enabled = $2 WHERE id = $1", [
    P,
    on,
  ]);
}

async function setCanOrder(user: string, on: boolean) {
  await sql(
    h.db,
    "UPDATE project_membership SET can_order = $3 WHERE project_id = $1 AND user_id = $2",
    [P, user, on],
  );
}

const outletA = {
  outlet_id: OUTLET.a,
  contracts: [
    {
      id: CONTRACT.a2,
      name: "Alpha",
      active: false,
      counterparty_id: COUNTERPARTY.chain,
      counterparty_name: "Chain LLC",
      price_list_id: PRICE_LIST.base,
      warehouse_id: null,
      price_rules: [],
    },
    {
      id: CONTRACT.a1,
      name: "beta",
      active: true,
      counterparty_id: COUNTERPARTY.chain,
      counterparty_name: "Chain LLC",
      price_list_id: PRICE_LIST.base,
      warehouse_id: WAREHOUSE.main,
      price_rules: expect.arrayContaining([
        { product_id: SKU.juice, group_id: null, price_list_id: PRICE_LIST.vip },
        { product_id: null, group_id: GROUP.drinks, price_list_id: PRICE_LIST.vip },
      ]),
    },
  ],
  promos: [{ id: PROMO.now, name: "Autumn", starts_on: "2026-11-01", ends_on: "2026-11-30" }],
  closed_days: ["2026-11-10", "2026-11-15"],
  last_contract_id: CONTRACT.a1,
  last_warehouse_id: WAREHOUSE.main,
};

describe("O-1: orders off, on and the right to order", () => {
  const offCursors: Cursors = {};

  test("off by default: settings say so and every order stream is empty", async () => {
    const { settings, streams } = await pull(fromStart());
    expect(settings.timezone).toBe("Europe/Warsaw");
    expect(settings.orders).toEqual({
      enabled: false,
      allow_price_list_edit: false,
      allow_warehouse_edit: true,
      discount_edit: false,
      delivery_type_enabled: false,
      promo_enabled: false,
      vat_rate: null,
    });
    for (const stream of ORDER_STREAMS) {
      expect(streams[stream]).toMatchObject({ records: [], has_more: false, scope_changed: false });
      offCursors[stream] = streams[stream]?.next_cursor ?? null;
    }
  });

  test("on in the project, but the user has no «Может создавать заказы»: still empty", async () => {
    await setOrders(true);
    const { settings, streams } = await pull(offCursors);
    expect(settings.orders).toMatchObject({ enabled: false, vat_rate: "20.00" });
    for (const stream of ORDER_STREAMS) {
      expect(streams[stream]).toMatchObject({ records: [], scope_changed: false });
    }
  });

  test("the right to order changes the scope of every stream", async () => {
    await setCanOrder(USERS.fieldWorker.id, true);
    const { settings, streams } = await pull(offCursors);
    expect(settings.orders.enabled).toBe(true);
    for (const stream of ORDER_STREAMS) {
      expect(streams[stream]).toEqual({
        records: [],
        next_cursor: null,
        has_more: false,
        scope_changed: true,
      });
    }
  });

  test("a supervisor never orders, even with the flag", async () => {
    await setCanOrder(USERS.supervisor.id, true);
    const { settings, streams } = await pull(fromStart(), tokens.supervisor);
    expect(settings.orders.enabled).toBe(false);
    for (const stream of ORDER_STREAMS) expect(streams[stream]?.records).toEqual([]);
  });
});

describe("streams of a user who orders", () => {
  const cursors: Cursors = {};

  test("the directories of the project", async () => {
    const { streams } = await pull(fromStart());
    expect(streams.product_groups?.records).toEqual([
      {
        id: GROUP.drinks,
        name: "Drinks",
        parent_id: null,
        sort_index: 1,
        active: true,
        product_ids: [SKU.juice, SKU.water].sort(),
      },
      {
        id: GROUP.juices,
        name: "Juices",
        parent_id: GROUP.drinks,
        sort_index: null,
        active: true,
        product_ids: [SKU.juice],
      },
    ]);
    expect(streams.price_lists?.records).toEqual([
      { id: PRICE_LIST.base, name: "Base", active: true },
      { id: PRICE_LIST.vip, name: "VIP", active: true },
    ]);
    expect(streams.prices?.records).toEqual([
      {
        id: expect.any(String),
        price_list_id: PRICE_LIST.base,
        product_id: SKU.juice,
        price: "100.0000",
        active: true,
      },
      {
        id: expect.any(String),
        price_list_id: PRICE_LIST.vip,
        product_id: SKU.juice,
        price: "90.5000",
        active: true,
      },
    ]);
    expect(streams.warehouses?.records).toEqual([
      { id: WAREHOUSE.main, name: "Main", active: true },
      { id: WAREHOUSE.second, name: "Second", active: true },
    ]);
    expect(streams.stock?.records).toEqual([
      {
        id: expect.any(String),
        warehouse_id: WAREHOUSE.main,
        product_id: SKU.juice,
        quantity: 12,
        updated_at: expect.any(String),
        active: true,
      },
    ]);
    for (const stream of ORDER_STREAMS) cursors[stream] = streams[stream]?.next_cursor ?? null;
  });

  test("order data only of the user's own outlets, without past promos and days off", async () => {
    const { streams } = await pull({ outlet_order_data: null });
    expect(streams.outlet_order_data?.records).toEqual([outletA]);
  });

  test("orders of the user for 90 days, with lines and final lines", async () => {
    const { streams } = await pull({ orders: null });
    expect(streams.orders?.records).toEqual([
      {
        id: ORDER.recent,
        number: 1,
        outlet_id: OUTLET.a,
        visit_id: null,
        contract_id: CONTRACT.a1,
        warehouse_id: WAREHOUSE.main,
        price_list_id: PRICE_LIST.base,
        delivery_date: "2026-11-12",
        delivery_method: "shipment",
        promo_id: PROMO.now,
        promo_participation: false,
        discount_percent: "5.0",
        comment: "Ring twice",
        currency: "PLN",
        line_count: 1,
        total_quantity: 3,
        total_sum: "285.0000",
        total_vat: "25.9100",
        total_weight_kg: "3.750",
        device_total_sum: "300.0000",
        prices_changed: true,
        created_on_device_at: "2026-11-05T09:00:00.000Z",
        accepted_at: "2026-11-05T10:00:00.000Z",
        status: "accepted",
        final_lines_at: "2026-11-06T09:00:00.000Z",
        lines: [
          {
            product_id: SKU.juice,
            quantity: 3,
            price_list_id: PRICE_LIST.base,
            discount_percent: null,
            unit_price: "100.0000",
            discounted_unit_price: "95.0000",
            line_sum: "285.0000",
            vat_rate: "10.00",
            vat: "25.9100",
            weight_kg: "3.750",
          },
        ],
        final_lines: [
          {
            product_id: SKU.juice,
            quantity: 2,
            discount_percent: null,
            unit_price: "95.0000",
            line_sum: "190.0000",
            vat: "17.2700",
            weight_kg: "2.500",
          },
        ],
      },
    ]);
  });

  test("nothing changed: the last cursors give empty pages", async () => {
    const { streams } = await pull(cursors);
    for (const stream of ORDER_STREAMS) {
      expect(streams[stream]).toMatchObject({ records: [], scope_changed: false });
      cursors[stream] = streams[stream]?.next_cursor ?? null;
    }
  });

  test("changes come in the next pull: a removed member, a new price, a deactivated rule", async () => {
    await sql(h.db, "UPDATE product_group_member SET active = false WHERE group_id = $1", [
      GROUP.juices,
    ]);
    await sql(h.db, "UPDATE product_price SET price = 110 WHERE price_list_id = $1", [
      PRICE_LIST.base,
    ]);
    await sql(h.db, "UPDATE stock SET active = false");
    await sql(h.db, "UPDATE contract_price_rule SET active = false WHERE group_id = $1", [
      GROUP.drinks,
    ]);
    // A final line arrives again: the order comes again.
    await sql(h.db, "UPDATE sales_order SET final_lines_at = now() WHERE id = $1", [ORDER.recent]);
    // Hand-over to the connector does not change the order for the device (ADR-0128 п. 2).
    await sql(h.db, "UPDATE sales_order SET transfer_status = 'pending' WHERE id = $1", [
      ORDER.supervisor,
    ]);
    const { streams } = await pull(cursors);
    expect(streams.product_groups?.records).toEqual([
      expect.objectContaining({ id: GROUP.juices, product_ids: [] }),
    ]);
    expect(streams.prices?.records).toEqual([
      expect.objectContaining({ price_list_id: PRICE_LIST.base, price: "110.0000" }),
    ]);
    expect(streams.stock?.records).toEqual([expect.objectContaining({ active: false })]);
    expect(streams.price_lists?.records).toEqual([]);
    expect(streams.warehouses?.records).toEqual([]);
    const [data] = (streams.outlet_order_data?.records ?? []) as (typeof outletA)[];
    expect(data?.contracts[1]?.price_rules).toEqual([
      { product_id: SKU.juice, group_id: null, price_list_id: PRICE_LIST.vip },
    ]);
    expect(streams.orders?.records.map((o) => o.id)).toEqual([ORDER.recent]);
    for (const stream of ORDER_STREAMS) cursors[stream] = streams[stream]?.next_cursor ?? null;
  });

  test("a new outlet of the user changes the scope of the outlet data only", async () => {
    await sql(
      h.db,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [T, P, USERS.fieldWorker.id, OTHER_OUTLET],
    );
    const { streams } = await pull(cursors);
    expect(streams.outlet_order_data?.scope_changed).toBe(true);
    expect(streams.prices?.scope_changed).toBe(false);
    expect(streams.orders?.scope_changed).toBe(false);
    const all = await pullAll("outlet_order_data");
    expect(all.records.map((r) => r.outlet_id).sort()).toEqual([OUTLET.a, OTHER_OUTLET].sort());
    cursors.outlet_order_data = all.cursor;
  });

  test("a deactivated promo link, day off or contract brings the outlet again", async () => {
    await sql(h.db, "UPDATE promo_outlet SET active = false WHERE promo_id = $1", [PROMO.now]);
    const promo = await pull({ outlet_order_data: cursors.outlet_order_data ?? null });
    const [afterPromo] = (promo.streams.outlet_order_data?.records ?? []) as (typeof outletA)[];
    expect(afterPromo).toMatchObject({ outlet_id: OUTLET.a, promos: [] });
    await sql(h.db, "UPDATE outlet_closed_day SET active = false WHERE day = '2026-11-15'");
    const day = await pull({
      outlet_order_data: promo.streams.outlet_order_data?.next_cursor ?? null,
    });
    const [afterDay] = (day.streams.outlet_order_data?.records ?? []) as (typeof outletA)[];
    expect(afterDay).toMatchObject({ outlet_id: OUTLET.a, closed_days: ["2026-11-10"] });
    await sql(h.db, "UPDATE contract SET active = false WHERE id = $1", [CONTRACT.a1]);
    const contracts = await pull({
      outlet_order_data: day.streams.outlet_order_data?.next_cursor ?? null,
    });
    const [afterContract] = (contracts.streams.outlet_order_data?.records ??
      []) as (typeof outletA)[];
    expect(afterContract?.contracts.map((c) => [c.id, c.active])).toEqual([
      [CONTRACT.a2, false],
      [CONTRACT.a1, false],
    ]);
    // The worker's last order still names its contract and warehouse, not the supervisor's.
    expect(afterContract).toMatchObject({
      last_contract_id: CONTRACT.a1,
      last_warehouse_id: WAREHOUSE.main,
    });
    cursors.outlet_order_data = contracts.streams.outlet_order_data?.next_cursor ?? null;
  });

  test("an outlet of the user's plan alone is in the scope too", async () => {
    await sql(
      h.db,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, 'O-3', 'Planned outlet', 'Europe/Warsaw')`,
      [PLAN_OUTLET, T, P],
    );
    await sql(
      h.db,
      `INSERT INTO contract (tenant_id, project_id, external_code, name, outlet_id,
                             counterparty_id, price_list_id)
       VALUES ($1, $2, 'K-P', 'Planned', $3, $4, $5)`,
      [T, P, PLAN_OUTLET, COUNTERPARTY.chain, PRICE_LIST.base],
    );
    await sql(
      h.db,
      `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
       VALUES ($1, $2, $3, $4, $5, '{1,2,3,4,5,6,7}', '2026-10-01')`,
      [PLAN_RULE, T, P, USERS.fieldWorker.id, PLAN_OUTLET],
    );
    await sql(
      h.db,
      `INSERT INTO visit_plan (tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
       VALUES ($1, $2, $3, $4, '2026-11-11', $5)`,
      [T, P, USERS.fieldWorker.id, PLAN_OUTLET, PLAN_RULE],
    );
    const { streams } = await pull({ outlet_order_data: cursors.outlet_order_data ?? null });
    expect(streams.outlet_order_data?.scope_changed).toBe(true);
    const all = await pullAll("outlet_order_data");
    expect(all.records.map((r) => r.outlet_id).sort()).toEqual(
      [OUTLET.a, OTHER_OUTLET, PLAN_OUTLET].sort(),
    );
  });

  test("turning orders off changes the scope and leaves the streams empty", async () => {
    await setOrders(false);
    const { settings, streams } = await pull(cursors);
    expect(settings.orders.enabled).toBe(false);
    for (const stream of ORDER_STREAMS) expect(streams[stream]?.scope_changed).toBe(true);
    const again = await pull(fromStart());
    for (const stream of ORDER_STREAMS) expect(again.streams[stream]?.records).toEqual([]);
    await setOrders(true);
  });

  test("taking the right to order away changes the scope and empties the streams", async () => {
    const { streams: before } = await pull(fromStart());
    const live = Object.fromEntries(
      ORDER_STREAMS.map((s) => [s, before[s]?.next_cursor ?? null]),
    ) as Cursors;
    await setCanOrder(USERS.fieldWorker.id, false);
    const { settings, streams } = await pull(live);
    expect(settings.orders.enabled).toBe(false);
    for (const stream of ORDER_STREAMS) expect(streams[stream]?.scope_changed).toBe(true);
    const again = await pull(fromStart());
    for (const stream of ORDER_STREAMS) expect(again.streams[stream]?.records).toEqual([]);
    await setCanOrder(USERS.fieldWorker.id, true);
  });
});

describe("one number shared by many outlets (ADR-0131 п. 5)", () => {
  test("a counterparty of 600 outlets: every outlet comes once, pages of at most 500", async () => {
    await sql(
      h.db,
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       SELECT ('0a2a0000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid, $1, $2,
              'M-' || n, 'Many ' || n, 'Europe/Warsaw'
         FROM generate_series(1, $3::int) n`,
      [T, P, MANY],
    );
    await sql(
      h.db,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
       SELECT $1, $2, $3, ('0a2a0000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid
         FROM generate_series(1, $4::int) n`,
      [T, P, USERS.fieldWorker.id, MANY],
    );
    await sql(
      h.db,
      `INSERT INTO contract (tenant_id, project_id, external_code, name, outlet_id,
                             counterparty_id, price_list_id)
       SELECT $1, $2, 'MK-' || n, 'Contract', ('0a2a0000-0000-4000-8000-' || lpad(to_hex(n), 12, '0'))::uuid,
              $3, $4
         FROM generate_series(1, $5::int) n`,
      [T, P, COUNTERPARTY.chain, PRICE_LIST.base, MANY],
    );
    const first = await pullAll("outlet_order_data");
    expect(first.records).toHaveLength(MANY + 3);
    const cursor = first.cursor;
    // One update gives every outlet of the counterparty the same number.
    await sql(h.db, "UPDATE counterparty SET name = 'Chain JSC' WHERE id = $1", [
      COUNTERPARTY.chain,
    ]);
    const next = await pullAll("outlet_order_data", cursor);
    expect(next.pages.map((p) => p.records.length)).toEqual([PAGE_SIZE, MANY + 3 - PAGE_SIZE]);
    expect(next.pages.every((p) => !p.scope_changed)).toBe(true);
    const ids = next.records.map((r) => r.outlet_id);
    expect(new Set(ids).size).toBe(MANY + 3);
    const names = next.records.flatMap((r) =>
      (r.contracts as { counterparty_name: string }[]).map((c) => c.counterparty_name),
    );
    expect(new Set(names)).toEqual(new Set(["Chain JSC"]));
    expect(
      (await pull({ outlet_order_data: next.cursor })).streams.outlet_order_data?.records,
    ).toEqual([]);
  });

  test("the query continues inside a number from the id in the cursor", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const ctx = { tenantId: T, projectId: P, userId: USERS.fieldWorker.id };
      const outlets = [OUTLET.a, OTHER_OUTLET];
      const read = (after: { seq: number; id: string | undefined }) =>
        appDb.withContext(ctx, (tx) =>
          syncOrders.outletOrderData(tx, USERS.fieldWorker.id, outlets, "2026-11-10", after, 1),
        );
      const [one] = await read({ seq: 0, id: undefined });
      expect(one).toBeDefined();
      const [two] = await read({ seq: one?.changeSeq ?? 0, id: one?.outletId });
      expect(two?.outletId).not.toBe(one?.outletId);
      expect(await read({ seq: two?.changeSeq ?? 0, id: two?.outletId })).toEqual([]);
    } finally {
      await appDb.close();
    }
  });
});

describe("new fields of SKU and outlets", () => {
  test("SKU carry weight and VAT rate, outlets the public name", async () => {
    const { streams } = await pull({ products: null, outlets: null });
    const products = streams.products?.records as { id: string }[];
    expect(products.find((p) => p.id === SKU.juice)).toMatchObject({
      weight_kg: "1.250",
      vat_rate: "10.00",
    });
    expect(products.find((p) => p.id === SKU.water)).toMatchObject({
      weight_kg: "0.500",
      vat_rate: null,
    });
    const outlets = streams.outlets?.records as { id: string }[];
    expect(outlets.find((o) => o.id === OUTLET.a)).toMatchObject({ public_name: "Shop «A»" });
    expect(outlets.find((o) => o.id === OTHER_OUTLET)).toMatchObject({ public_name: null });
  });
});

describe("O-13: isolation", () => {
  test("a worker of another tenant gets only the data of their project", async () => {
    await sql(h.db, "UPDATE project SET order_vat_rate = 7, orders_enabled = true WHERE id = $1", [
      B.project,
    ]);
    await sql(
      h.db,
      "UPDATE project_membership SET can_order = true WHERE project_id = $1 AND user_id = $2",
      [B.project, B.worker.id],
    );
    const { settings, streams } = await pull(fromStart(), tokens.workerB, B.project);
    expect(settings.orders).toMatchObject({ enabled: true, vat_rate: "7.00" });
    for (const stream of ORDER_STREAMS) expect(streams[stream]?.records).toEqual([]);
  });

  test("the context of another project alone hides the rows, whatever the arguments", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const asB = { tenantId: B.tenant, projectId: B.project, userId: B.worker.id };
      const rows = await appDb.withContext(asB, async (tx) => ({
        groups: await syncOrders.productGroups(tx, 0, 10),
        prices: await syncOrders.prices(tx, 0, 10),
        lists: await syncOrders.priceLists(tx, 0, 10),
        warehouses: await syncOrders.warehouses(tx, 0, 10),
        stock: await syncOrders.stock(tx, 0, 10),
        data: await syncOrders.outletOrderData(
          tx,
          USERS.fieldWorker.id,
          [OUTLET.a],
          "2026-01-01",
          { seq: 0, id: undefined },
          10,
        ),
        orders: await syncOrders.orders(
          tx,
          USERS.fieldWorker.id,
          // The clock of the stand: project A's orders are inside this window.
          new Date("2026-11-11T08:00:00Z"),
          0,
          10,
        ),
      }));
      expect(rows).toEqual({
        groups: [],
        prices: [],
        lists: [],
        warehouses: [],
        stock: [],
        data: [],
        orders: [],
      });
    } finally {
      await appDb.close();
    }
  });
});

test("the orders window counts 90 days back from now", () => {
  expect(ordersSince(new Date("2026-11-11T08:00:00Z")).toISOString()).toBe(
    "2026-08-13T08:00:00.000Z",
  );
});
