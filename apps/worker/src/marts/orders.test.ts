// Marts of orders (task O.16, RFC-7 «Отчётность», ADR-0140): `order_accepted` writes the order and
// its lines with the sums the server computed (O-12: the report adds up to the order cards); the
// filling at start and `rebuild-reports` give orders accepted before O.16 their rows.
import { randomUUID } from "node:crypto";
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addOrder,
  addOrderDirectories,
  createWorld,
  enqueue,
  mart,
  migratedDatabase,
  type OrderWorld,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { processBatch } from "./outbox.ts";
import { FILL_ORDERS_BATCH, fillOrders, rebuildProject } from "./rebuild.ts";
import { refreshOrders } from "./refresh.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let w: World;
let d: OrderWorld;
let other: World;
let od: OrderWorld;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 3 });
  w = await createWorld(db.ownerUrl, "Orders");
  d = await addOrderDirectories(db.ownerUrl, w);
  other = await createWorld(db.ownerUrl, "Other");
  od = await addOrderDirectories(db.ownerUrl, other);
});

afterAll(async () => {
  await app?.close();
});

const q = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
const NONE = { status: null, nextAt: null } as const;

/** Rows of a mart of orders with the date as text (`pg` reads a date into a local `Date`). */
const rows = async (table: "fact_order" | "fact_order_line", world: World, orderBy: string) =>
  (await mart(db.ownerUrl, table, world, orderBy)).map(
    (r): Record<string, unknown> => ({
      ...r,
      order_date: (r.order_date as Date).toLocaleDateString("sv"),
    }),
  );

async function drain(world: World) {
  for (let r = await processBatch(app, world.ctx); r.done > 0; ) {
    r = await processBatch(app, world.ctx);
  }
}

/** Sums of the marts and of the working tables of the project, as text of numeric. */
async function sums(world: World) {
  const [orders] = await q(
    `SELECT count(*)::int AS n, sum(total_sum)::text AS total, sum(total_vat)::text AS vat,
            sum(line_count)::int AS lines
       FROM sales_order WHERE project_id = $1`,
    [world.project],
  );
  const [facts] = await q(
    `SELECT count(*)::int AS n, sum(total_sum)::text AS total, sum(total_vat)::text AS vat,
            sum(line_count)::int AS lines
       FROM rpt.fact_order WHERE project_id = $1`,
    [world.project],
  );
  const [factLines] = await q(
    `SELECT count(*)::int AS n, sum(line_sum)::text AS total, sum(quantity)::int AS quantity
       FROM rpt.fact_order_line WHERE project_id = $1`,
    [world.project],
  );
  return { orders, facts, factLines };
}

describe("order_accepted", () => {
  test("writes the order and its lines with the server's sums, on the day of the project", async () => {
    const [p1, p2] = w.products;
    const visit = randomUUID();
    // 23:30Z on the 14th is 01:30 on the 15th in Warsaw: the order is of the 15th.
    const id = await addOrder(db.ownerUrl, w, d, 7, NONE, {
      acceptedAt: "2026-10-14T23:30:00Z",
      visitId: visit,
      lines: [
        { product: p1, quantity: 2, lineSum: "19.98", vat: "3.6030", weightKg: "1.000" },
        { product: p2, quantity: 5, lineSum: "100.0500", vat: "18.0400", weightKg: "2.500" },
      ],
    });
    await enqueue(db.ownerUrl, w, "order_accepted", { order_id: id });
    await drain(w);

    const [fact] = await rows("fact_order", w, "order_id");
    expect(fact).toMatchObject({
      order_id: id,
      order_date: "2026-10-15",
      number: 7,
      user_id: w.worker,
      supervisor_id: w.supervisor,
      outlet_id: w.outlet,
      visit_id: visit,
      currency: "EUR",
      line_count: 2,
      total_quantity: 7,
      total_sum: "120.0300",
      total_vat: "21.6430",
      total_weight_kg: "3.500",
      prices_changed: false,
    });
    const lines = await rows("fact_order_line", w, "order_id, position");
    expect(lines).toEqual([
      expect.objectContaining({
        order_id: id,
        position: 0,
        order_date: "2026-10-15",
        number: 7,
        user_id: w.worker,
        supervisor_id: w.supervisor,
        outlet_id: w.outlet,
        product_id: p1,
        quantity: 2,
        line_sum: "19.9800",
        vat: "3.6030",
        weight_kg: "1.000",
      }),
      expect.objectContaining({ position: 1, product_id: p2, quantity: 5, line_sum: "100.0500" }),
    ]);
    // O-12: the marts add up to the orders.
    const s = await sums(w);
    expect(s.facts).toEqual(s.orders);
    expect(s.factLines).toEqual({ n: 2, total: "120.0300", quantity: 7 });
    expect(await q(`SELECT 1 FROM rpt_outbox WHERE project_id = $1`, [w.project])).toEqual([]);
  });

  test("a repeated or merged event gives the same rows, and only of its project", async () => {
    const second = await addOrder(db.ownerUrl, w, d, 8, NONE);
    const foreign = await addOrder(db.ownerUrl, other, od, 1, NONE);
    const before = await rows("fact_order", w, "order_id");
    await enqueue(db.ownerUrl, w, "order_accepted", { order_id: second });
    await enqueue(db.ownerUrl, w, "order_accepted", { order_id: second });
    // An id of another project in the payload finds nothing under RLS.
    await enqueue(db.ownerUrl, w, "order_accepted", { order_id: foreign });
    await drain(w);
    const after = await rows("fact_order", w, "order_id");
    expect(after).toHaveLength(before.length + 1);
    expect(after.find((r) => r.order_id === second)).toMatchObject({
      order_date: "2026-11-11",
      total_sum: "300.0000",
    });
    expect(await rows("fact_order", other, "order_id")).toEqual([]);
    const s = await sums(w);
    expect(s.facts).toEqual(s.orders);
  });

  test("an event without an order id stays in the queue with its error", async () => {
    await enqueue(db.ownerUrl, w, "order_accepted", {});
    const result = await processBatch(app, w.ctx);
    expect(result.failed).toHaveLength(1);
    const [row] = await q(`SELECT attempts, last_error FROM rpt_outbox WHERE project_id = $1`, [
      w.project,
    ]);
    expect(row).toMatchObject({ attempts: 1 });
    expect(String(row?.last_error)).toContain("order_id is missing");
    await q(`DELETE FROM rpt_outbox WHERE project_id = $1`, [w.project]);
  });
});

describe("orders accepted before O.16", () => {
  test("fillOrders gives every order without rows its rows, in batches, once", async () => {
    const world = await createWorld(db.ownerUrl, "Before");
    const dirs = await addOrderDirectories(db.ownerUrl, world);
    for (let n = 1; n <= 5; n++) await addOrder(db.ownerUrl, world, dirs, n, NONE);
    // Batches of 2: 2 + 2 + 1, each its own transaction.
    let transactions = 0;
    const counted: typeof app = {
      ...app,
      withContext: (ctx, fn) => {
        transactions++;
        return app.withContext(ctx, fn);
      },
    };
    expect(await fillOrders(counted, world.ctx, 2)).toBe(5);
    expect(transactions).toBe(3);
    expect(await fillOrders(app, world.ctx)).toBe(0);
    expect(FILL_ORDERS_BATCH).toBe(500);
    const s = await sums(world);
    expect(s.facts).toEqual(s.orders);
    expect(s.factLines?.n).toBe(5);
    // The order of the other project never had its event: filled there, and only there.
    expect(await fillOrders(app, other.ctx)).toBe(1);
    expect(await fillOrders(app, other.ctx)).toBe(0);
  });

  test("a day's refresh replaces a row stored under another day (time zone changed)", async () => {
    const world = await createWorld(db.ownerUrl, "Moved day");
    const dirs = await addOrderDirectories(db.ownerUrl, world);
    const id = await addOrder(db.ownerUrl, world, dirs, 1, NONE, {
      acceptedAt: "2026-10-12T10:00:00Z",
    });
    expect(await fillOrders(app, world.ctx)).toBe(1);
    await q(`UPDATE rpt.fact_order SET order_date = '2026-10-11' WHERE order_id = $1`, [id]);
    await q(`UPDATE rpt.fact_order_line SET order_date = '2026-10-11' WHERE order_id = $1`, [id]);
    await app.withContext(world.ctx, (tx) => refreshOrders(tx, { date: "2026-10-12" }));
    const facts = await rows("fact_order", world, "order_id");
    expect(facts.map((f) => [f.order_id, f.order_date])).toEqual([[id, "2026-10-12"]]);
    const lines = await rows("fact_order_line", world, "order_id, position");
    expect(lines.map((l) => l.order_date)).toEqual(["2026-10-12"]);
  });

  test("rebuild-reports writes the rows of orders day by day, stale ones replaced", async () => {
    const world = await createWorld(db.ownerUrl, "Rebuild orders");
    const dirs = await addOrderDirectories(db.ownerUrl, world);
    const first = await addOrder(db.ownerUrl, world, dirs, 1, NONE, {
      acceptedAt: "2026-10-12T10:00:00Z",
    });
    await addOrder(db.ownerUrl, world, dirs, 2, NONE, { acceptedAt: "2026-10-13T10:00:00Z" });
    // A stale row and a row of an order that no longer exists in the working tables.
    await q(
      `INSERT INTO rpt.fact_order (order_id, tenant_id, project_id, order_date, number, user_id,
         outlet_id, accepted_at, currency, line_count, total_quantity, total_sum, total_vat,
         total_weight_kg, prices_changed)
       VALUES ($1, $2, $3, '2026-10-12', 99, $4, $5, now(), 'EUR', 1, 1, 1, 0, 0, false)`,
      [randomUUID(), world.tenant, world.project, world.worker, world.outlet],
    );
    const result = await rebuildProject(app, world.ctx);
    expect(result.days).toBe(2);
    const facts = await rows("fact_order", world, "number");
    expect(facts.map((f) => [f.number, f.order_date])).toEqual([
      [1, "2026-10-12"],
      [2, "2026-10-13"],
    ]);
    expect(facts[0]?.order_id).toBe(first);
    const s = await sums(world);
    expect(s.facts).toEqual(s.orders);
  });
});
