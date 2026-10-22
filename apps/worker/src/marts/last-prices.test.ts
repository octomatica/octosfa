// Last prices of outlets (task 5.12, ADR-0068): `rpt.last_price` from the facts of answers by the
// event `visit_accepted`, by a rebuild and by the filling of a project whose marts came before it.
// Dates are relative to today: the window is the last 90 days of the project's calendar.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  enqueue,
  migratedDatabase,
  query,
  setAnswers,
  type TestDatabase,
  type VisitInput,
  type World,
} from "../../test/db.ts";
import { processBatch } from "./outbox.ts";
import { fillLastPrices, rebuildProject } from "./rebuild.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let w: World;
let other: World;

beforeAll(async () => {
  db = await migratedDatabase();
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  w = await createWorld(db.ownerUrl, "Main");
  other = await createWorld(db.ownerUrl, "Other");
});

afterAll(async () => {
  await app?.close();
});

const q = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);

/** The day `n` days before today (UTC; the project is in Warsaw, a few days off the edges). */
function daysAgo(n: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

async function drain(world: World) {
  for (let r = await processBatch(app, world.ctx); r.done > 0; ) {
    r = await processBatch(app, world.ctx);
  }
}

/** A visit accepted by the API: its rows and the event, then the worker. */
async function accepted(world: World, input: VisitInput) {
  const visit = await addVisit(db.ownerUrl, world, input);
  await enqueue(db.ownerUrl, world, "visit_accepted", { visit_id: visit.id });
  await drain(world);
  return visit.id;
}

/** A correction: new answers of the visit and the event again. */
async function corrected(
  world: World,
  visit: string,
  date: string,
  answers: VisitInput["answers"],
) {
  await setAnswers(db.ownerUrl, world, visit, date, answers ?? []);
  await enqueue(db.ownerUrl, world, "visit_accepted", { visit_id: visit });
  await drain(world);
}

interface Row {
  outlet_id: string;
  product_id: string;
  question_key: string;
  value: string;
  visit_date: string;
  active: boolean;
  change_seq: number;
}

async function prices(world: World): Promise<Row[]> {
  const rows = await q(
    `SELECT outlet_id, product_id, question_key, value::text, visit_date::text, active,
            change_seq::int AS change_seq
       FROM rpt.last_price WHERE project_id = $1
      ORDER BY outlet_id = $2 DESC, product_id = $3 DESC, question_key`,
    [world.project, world.outlet, world.products[0]],
  );
  return rows as Row[];
}

const brief = (rows: Row[]) =>
  rows.map((r) => [
    r.outlet_id === w.outlet ? "o1" : "o2",
    r.product_id === w.products[0] ? "p1" : "p2",
    r.value,
    r.visit_date,
    r.active,
  ]);

describe("visit_accepted", () => {
  let first: string;
  let seq: Row[];

  test("the money answers per SKU of a visit become last prices; other answers do not", async () => {
    const [p1, p2] = w.products;
    first = await accepted(w, {
      date: daysAgo(10),
      answers: [
        { key: "facings", value: 12 },
        { key: "on_shelf", value: true, product: p1 },
        { key: "price", value: "4.99", product: p1 },
        { key: "price", value: "2.50", product: p2 },
        { key: "sku_facings", value: 3, product: p1 },
      ],
    });
    seq = await prices(w);
    expect(brief(seq)).toEqual([
      ["o1", "p1", "4.99", daysAgo(10), true],
      ["o1", "p2", "2.50", daysAgo(10), true],
    ]);
    expect(seq.map((r) => r.question_key)).toEqual(["price", "price"]);
    expect(await prices(other)).toEqual([]);
  });

  test("a later visit writes only what changed; the same event again changes nothing", async () => {
    const [p1, p2] = w.products;
    await accepted(w, {
      date: daysAgo(5),
      answers: [
        { key: "price", value: "5.19", product: p1 },
        { key: "price", value: "2.50", product: p2 },
      ],
    });
    const now = await prices(w);
    expect(brief(now)).toEqual([
      ["o1", "p1", "5.19", daysAgo(5), true],
      ["o1", "p2", "2.50", daysAgo(5), true],
    ]);
    // The date moved, so both rows changed; their numbers grew.
    expect(now[0]?.change_seq).toBeGreaterThan(seq[0]?.change_seq ?? 0);
    seq = now;
    // A visit of another outlet leaves these rows as they are.
    await accepted(w, {
      date: daysAgo(3),
      outlet: w.outlet2,
      answers: [{ key: "price", value: "6.00", product: p1 }],
    });
    const after = await prices(w);
    expect(after.slice(0, 2)).toEqual(seq);
    expect(brief(after.slice(2))).toEqual([["o2", "p1", "6.00", daysAgo(3), true]]);
    // The same event again changes nothing.
    await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: first });
    await drain(w);
    expect(await prices(w)).toEqual(after);
  });

  test("a corrected visit changes the last price: back to the earlier visit, or removed", async () => {
    const [p1, p2] = w.products;
    const latest = await accepted(w, {
      date: daysAgo(2),
      answers: [{ key: "price", value: "5.49", product: p1 }],
    });
    expect(brief(await prices(w)).slice(0, 1)).toEqual([["o1", "p1", "5.49", daysAgo(2), true]]);
    // The price is taken out of the latest visit: the one of the visit before comes back.
    await corrected(w, latest, daysAgo(2), [{ key: "on_shelf", value: false, product: p1 }]);
    expect(brief(await prices(w)).slice(0, 2)).toEqual([
      ["o1", "p1", "5.19", daysAgo(5), true],
      ["o1", "p2", "2.50", daysAgo(5), true],
    ]);
    // No price of p2 is left in the window: removed, the row stays.
    await q(`DELETE FROM answer WHERE project_id = $1 AND product_id = $2`, [w.project, p2]);
    const visits = await q(`SELECT id FROM visit WHERE project_id = $1 AND outlet_id = $2`, [
      w.project,
      w.outlet,
    ]);
    for (const v of visits) await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: v.id });
    await drain(w);
    const removed = (await prices(w))[1];
    expect(removed).toMatchObject({ value: "2.50", active: false });
    expect(removed?.change_seq).toBeGreaterThan(seq[1]?.change_seq ?? 0);
  });

  test("cancelled visits and answers older than 90 days do not count", async () => {
    const [, p2] = w.products;
    await accepted(w, {
      date: daysAgo(1),
      status: "cancelled",
      answers: [{ key: "price", value: "1.00", product: p2 }],
    });
    await accepted(w, {
      date: daysAgo(95),
      answers: [{ key: "price", value: "1.50", product: p2 }],
    });
    expect((await prices(w))[1]).toMatchObject({ value: "2.50", active: false });
    // Back in the window: active again.
    await accepted(w, {
      date: daysAgo(4),
      answers: [{ key: "price", value: "2.75", product: p2 }],
    });
    expect((await prices(w))[1]).toMatchObject({ value: "2.75", active: true });
  });
});

describe("rebuild and filling", () => {
  test("a rebuild writes the same last prices, without new numbers", async () => {
    const before = await prices(w);
    await rebuildProject(app, w.ctx, { from: daysAgo(0) });
    expect(await prices(w)).toEqual(before);
  });

  test("a project filled before last prices existed gets them once", async () => {
    const fresh = await createWorld(db.ownerUrl, "Fresh");
    await accepted(fresh, {
      date: daysAgo(7),
      answers: [{ key: "price", value: "3.33", product: fresh.products[0] }],
    });
    // As the marts of staging were before task 5.12: facts, but no last prices.
    await q(`DELETE FROM rpt.last_price WHERE project_id = $1`, [fresh.project]);
    expect(await fillLastPrices(app, fresh.ctx)).toBe(true);
    expect((await prices(fresh)).map((r) => [r.value, r.active])).toEqual([["3.33", true]]);
    expect(await fillLastPrices(app, fresh.ctx)).toBe(false);
    // A project without answers per SKU needs nothing.
    expect(await fillLastPrices(app, other.ctx)).toBe(false);
  });
});
