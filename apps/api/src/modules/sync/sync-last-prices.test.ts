// S5-P1 (task 5.12, ADR-0068): stream `last_prices` of the mobile pull against Postgres in a
// container — the flag `price_hint` in settings and in the scope, only the user's own outlets, the
// 90-day window, a changed or removed price by the cursor, `scope_changed` when
// the outlets change, isolation and RLS. Rows of `rpt.last_price` are written as the worker leaves
// them (owner, the trigger gives `change_seq`); how the worker computes them is tested in @sfa/worker.
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { syncLastPrices } from "../reports/index.ts";
import { lastPricesFrom } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
/** An outlet of project A not assigned to the field worker. */
const OTHER_OUTLET = "0d000000-0000-4000-8000-0000000000a2";
const SKU = {
  juice: "0a100000-0000-4000-8000-000000000001",
  water: "0a100000-0000-4000-8000-000000000002",
  old: "0a100000-0000-4000-8000-000000000003",
  gone: "0a100000-0000-4000-8000-000000000004",
  b: "0b100000-0000-4000-8000-000000000001",
};

async function price(
  db: TestDatabase,
  p: {
    tenant?: string;
    project?: string;
    outlet: string;
    product: string;
    key?: string;
    value: string;
    date: string;
    active?: boolean;
  },
) {
  await query(
    db.ownerUrl,
    `INSERT INTO rpt.last_price (tenant_id, project_id, outlet_id, product_id, question_key, value,
                                 visit_date, active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (project_id, outlet_id, product_id, question_key) DO UPDATE
        SET value = excluded.value, visit_date = excluded.visit_date, active = excluded.active`,
    [
      p.tenant ?? IDS.tenant,
      p.project ?? P,
      p.outlet,
      p.product,
      p.key ?? "shelf_price",
      p.value,
      p.date,
      p.active ?? true,
    ],
  );
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'O-2', 'Other outlet', 'Europe/Warsaw')`,
    [OTHER_OUTLET, IDS.tenant, P],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [IDS.tenant, P, USERS.fieldWorker.id, OUTLET.a],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [B.tenant, B.project, B.worker.id, OUTLET.b],
  );
  // Today is 2026-10-15 in Warsaw: the window starts on 2026-07-18.
  await price(db, { outlet: OUTLET.a, product: SKU.juice, value: "4.99", date: "2026-10-08" });
  await price(db, {
    outlet: OUTLET.a,
    product: SKU.juice,
    key: "promo_price",
    value: "3.49",
    date: "2026-07-18",
  });
  await price(db, { outlet: OUTLET.a, product: SKU.old, value: "2.00", date: "2026-07-17" });
  await price(db, {
    outlet: OUTLET.a,
    product: SKU.gone,
    value: "7.00",
    date: "2026-10-01",
    active: false,
  });
  await price(db, { outlet: OTHER_OUTLET, product: SKU.water, value: "1.20", date: "2026-10-14" });
  await price(db, {
    tenant: B.tenant,
    project: B.project,
    outlet: OUTLET.b,
    product: SKU.b,
    value: "9.99",
    date: "2026-10-14",
  });
}

let h: Harness;
const tokens = { worker: "", workerB: "", admin: "" };

beforeAll(async () => {
  // Thursday 2026-10-15, 10:00 in Warsaw.
  h = await harness(undefined, { seed, start: new Date("2026-10-15T08:00:00Z") });
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
  const login = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  tokens.admin = login.json().access_token;
});

afterAll(async () => {
  await h?.close();
});

interface LastPrice {
  outlet_id: string;
  product_id: string;
  question_key: string;
  value: string;
  date: string;
  active: boolean;
}

interface Page {
  records: LastPrice[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

async function pull(cursor: string | null, token = tokens.worker, project = P) {
  const res = await h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: { streams: { last_prices: { cursor } } },
  });
  expect(res.statusCode).toBe(200);
  const body = res.json();
  return { page: body.streams.last_prices as Page, priceHint: body.settings.price_hint };
}

async function setHint(on: boolean, project = P) {
  if (project !== P) {
    await query(h.db.ownerUrl, "UPDATE project SET price_hint = $2 WHERE id = $1", [project, on]);
    return;
  }
  const res = await h.app.inject({
    method: "PATCH",
    url: `${ADMIN}/projects/${P}/settings`,
    headers: { authorization: `Bearer ${tokens.admin}` },
    payload: { price_hint: on },
  });
  expect(res.statusCode).toBe(200);
}

const juice: LastPrice = {
  outlet_id: OUTLET.a,
  product_id: SKU.juice,
  question_key: "shelf_price",
  value: "4.99",
  date: "2026-10-08",
  active: true,
};
const promo: LastPrice = {
  ...juice,
  question_key: "promo_price",
  value: "3.49",
  date: "2026-07-18",
};
const gone: LastPrice = {
  ...juice,
  product_id: SKU.gone,
  value: "7.00",
  date: "2026-10-01",
  active: false,
};

describe("S5-P1: scope and flag", () => {
  let offCursor: string;
  let cursor: string;

  test("the flag is off by default: settings say so and the stream is empty", async () => {
    const { page, priceHint } = await pull(null);
    expect(priceHint).toBe(false);
    expect(page).toMatchObject({ records: [], has_more: false, scope_changed: false });
    expect(page.next_cursor).toEqual(expect.any(String));
    offCursor = page.next_cursor as string;
  });

  test("turning it on changes the scope; from the beginning — prices of own outlets in the window", async () => {
    await setHint(true);
    const stale = await pull(offCursor);
    expect(stale.page).toEqual({
      records: [],
      next_cursor: null,
      has_more: false,
      scope_changed: true,
    });
    const { page, priceHint } = await pull(null);
    expect(priceHint).toBe(true);
    // Not the other outlet's price, not the one before the window; the removed one, as removed.
    expect(page.records).toEqual([juice, promo, gone]);
    expect(page.has_more).toBe(false);
    cursor = page.next_cursor as string;
    expect((await pull(cursor)).page.records).toEqual([]);
  });

  test("a new price in the outlet and a removed one come in the next pull", async () => {
    await price(h.db, { outlet: OUTLET.a, product: SKU.juice, value: "5.19", date: "2026-10-15" });
    await price(h.db, {
      outlet: OUTLET.a,
      product: SKU.juice,
      key: "promo_price",
      value: "3.49",
      date: "2026-07-18",
      active: false,
    });
    // Unchanged: no new number, nothing to send.
    await price(h.db, { outlet: OUTLET.a, product: SKU.old, value: "2.00", date: "2026-07-17" });
    const { page } = await pull(cursor);
    expect(page.records).toEqual([
      { ...juice, value: "5.19", date: "2026-10-15" },
      { ...promo, active: false },
    ]);
    expect(page.scope_changed).toBe(false);
    cursor = page.next_cursor as string;
  });

  test("a new outlet of the user changes the scope and brings its prices", async () => {
    await query(
      h.db.ownerUrl,
      `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
      [IDS.tenant, P, USERS.fieldWorker.id, OTHER_OUTLET],
    );
    expect((await pull(cursor)).page.scope_changed).toBe(true);
    const { page } = await pull(null);
    expect(page.records.map((r) => [r.outlet_id, r.product_id, r.value, r.active])).toEqual([
      [OUTLET.a, SKU.gone, "7.00", false],
      [OTHER_OUTLET, SKU.water, "1.20", true],
      [OUTLET.a, SKU.juice, "5.19", true],
      [OUTLET.a, SKU.juice, "3.49", false],
    ]);
    cursor = page.next_cursor as string;
  });

  test("turning it off changes the scope and leaves the stream empty", async () => {
    await setHint(false);
    expect((await pull(cursor)).page.scope_changed).toBe(true);
    const { page, priceHint } = await pull(null);
    expect(priceHint).toBe(false);
    expect(page.records).toEqual([]);
  });
});

describe("isolation", () => {
  test("a worker of another tenant gets only the prices of their project", async () => {
    await setHint(true, B.project);
    const { page } = await pull(null, tokens.workerB, B.project);
    expect(page.records).toEqual([
      {
        outlet_id: OUTLET.b,
        product_id: SKU.b,
        question_key: "shelf_price",
        value: "9.99",
        date: "2026-10-14",
        active: true,
      },
    ]);
  });

  test("a worker of A cannot pull project B", async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${B.project}/sync/pull`,
      headers: { authorization: `Bearer ${tokens.worker}` },
      payload: { streams: { last_prices: { cursor: null } } },
    });
    expect(res.statusCode).toBe(403);
  });

  test("RLS alone hides the prices of another tenant's outlet", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const asA = { tenantId: IDS.tenant, projectId: P, userId: USERS.fieldWorker.id };
      const rows = await appDb.withContext(asA, (tx) =>
        syncLastPrices.page(tx, [OUTLET.b, OUTLET.a], "2026-01-01", 0, 10),
      );
      expect(new Set(rows.map((r) => r.outletId))).toEqual(new Set([OUTLET.a]));
    } finally {
      await appDb.close();
    }
  });
});

test("the window counts 90 days, today included", () => {
  expect(lastPricesFrom("2026-10-15", 90)).toBe("2026-07-18");
  expect(lastPricesFrom("2026-03-01", 1)).toBe("2026-03-01");
});
