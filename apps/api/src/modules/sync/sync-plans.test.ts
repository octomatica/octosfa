// S3-S1 (task 3.3, ADR-0041): stream `plans` of the mobile pull against Postgres in a container —
// the window «yesterday … +7», pages, a rule change in the next pull, the next day without a
// re-download, a deactivated outlet, plan outlets in the scope of `outlets`, no lost rows under a
// concurrent writer, the cancellation reasons and device settings, isolation and RLS.
import { createAppDatabase, lockChangeSeq, sql } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { syncOutlets } from "../catalog/index.ts";
import { syncPlans } from "../plans/index.ts";
import { fingerprint, outletsScope, PAGE_SIZE, plansScope } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
/** Outlets planned every day: 70 × 8 days of the window = 560 planned visits, two pages. */
const OUTLETS = 70;
const DAYS = 8;

const code = (n: number) => `S-${String(n).padStart(2, "0")}`;

const B_RULE = "0f100000-0000-4000-8000-0000000000b1";
const B_PLAN = "0f200000-0000-4000-8000-0000000000b1";

async function seed(db: TestDatabase) {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (tenant_id, project_id, external_code, name, timezone)
     SELECT $1, $2, 'S-' || lpad(n::text, 2, '0'), 'Shop ' || n, 'Europe/Warsaw'
       FROM generate_series(1, $3::int) AS n`,
    [IDS.tenant, P, OUTLETS],
  );
  // Project B: one planned visit of its worker, written as the owner.
  await query(
    db.ownerUrl,
    `INSERT INTO visit_plan_rule (id, tenant_id, project_id, user_id, outlet_id, weekdays, valid_from)
     VALUES ($1, $2, $3, $4, $5, '{1,2,3,4,5,6,7}', '2026-10-01')`,
    [B_RULE, B.tenant, B.project, B.worker.id, OUTLET.b],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit_plan (id, tenant_id, project_id, user_id, outlet_id, plan_date, rule_id)
     VALUES ($1, $2, $3, $4, $5, '2026-10-15', $6)`,
    [B_PLAN, B.tenant, B.project, B.worker.id, OUTLET.b, B_RULE],
  );
}

let h: Harness;
const tokens = { worker: "", workerB: "", admin: "" };

async function signIn() {
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
  const login = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  tokens.admin = login.json().access_token;
}

/** The next day: the clock moves, everyone signs in again, the daily expansion runs. */
async function nextDay() {
  h.advance(24 * 3600);
  await signIn();
  expect(await h.plans.expandAll()).toBe(0);
}

// Thursday 2026-10-15, 10:00 in Warsaw (the project's zone): the window starts on the 14th.
beforeAll(async () => {
  h = await harness(undefined, { seed, start: new Date("2026-10-15T08:00:00Z") });
  await signIn();
  const res = await admin("POST", `/projects/${P}/plan-rules/import`, {
    format: "csv",
    content_base64: Buffer.from(
      [
        "user_email,outlet_code,weekdays",
        ...Array.from(
          { length: OUTLETS },
          (_, i) => `${USERS.fieldWorker.email},${code(i + 1)},1 2 3 4 5 6 7`,
        ),
      ].join("\n"),
    ).toString("base64"),
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({ created: OUTLETS, errors: [] });
});

afterAll(async () => {
  await h?.close();
});

interface PlanRecord {
  id: string;
  outlet_id: string;
  date: string;
  template_key: string | null;
  position: number | null;
  active: boolean;
}

type Stream = "plans" | "outlets" | "outlet_assortment";

interface Page<R> {
  records: R[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

function admin(method: "POST" | "PATCH" | "GET", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${tokens.admin}` },
    ...(payload ? { payload } : {}),
  });
}

function pull(token: string, streams: object, project = P) {
  return h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: { streams },
  });
}

async function page<R = PlanRecord>(
  stream: Stream,
  cursor: string | null,
  token = tokens.worker,
  project = P,
): Promise<Page<R>> {
  const res = await pull(token, { [stream]: { cursor } }, project);
  expect(res.statusCode).toBe(200);
  return res.json().streams[stream];
}

/** Pulls a stream until `has_more` is false; the pages, the records and the final cursor. */
async function pullAll<R = PlanRecord>(
  stream: Stream = "plans",
  cursor: string | null = null,
  token = tokens.worker,
  project = P,
) {
  const pages: Page<R>[] = [];
  let next = cursor;
  for (;;) {
    const p = await page<R>(stream, next, token, project);
    pages.push(p);
    if (p.scope_changed) return { pages, cursor: null, records: [] as R[], scopeChanged: true };
    next = p.next_cursor;
    if (!p.has_more) break;
  }
  return { pages, cursor: next, records: pages.flatMap((p) => p.records), scopeChanged: false };
}

async function outletId(n: number): Promise<string> {
  const [row] = await query<{ id: string }>(
    h.db.ownerUrl,
    "SELECT id FROM outlet WHERE project_id = $1 AND external_code = $2",
    [P, code(n)],
  );
  if (!row) throw new Error(`no outlet ${code(n)}`);
  return row.id;
}

async function ruleOf(outlet: string): Promise<string> {
  const res = await admin("GET", `/projects/${P}/plan-rules?outlet_id=${outlet}&active=true`);
  expect(res.statusCode).toBe(200);
  const [rule] = res.json().rules;
  return rule.id;
}

function gate() {
  let open = () => {};
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { open, opened };
}

/** Resolves true if `p` settles within `ms`. */
const settles = (p: Promise<unknown>, ms = 400) =>
  Promise.race([p.then(() => true), new Promise((r) => setTimeout(() => r(false), ms))]);

const dates = (records: PlanRecord[]) => [...new Set(records.map((r) => r.date))].sort();

describe("fingerprints (ADR-0041 п. 2–3)", () => {
  test("outlets: the assignments alone while nothing is planned without one", () => {
    expect(outletsScope(42, [])).toBe(42);
    expect(outletsScope(42, ["b", "a"])).toBe(outletsScope(42, ["a", "b"]));
    expect(outletsScope(42, ["a"])).toBe(fingerprint("42:a"));
    expect(outletsScope(43, ["a"])).not.toBe(outletsScope(42, ["a"]));
  });

  test("plans: 0 while every planned outlet is active", () => {
    expect(plansScope([])).toBe(0);
    expect(plansScope(["b", "a"])).toBe(fingerprint("a,b"));
  });
});

describe("windowStart (RFC-1 «вчера … +7»)", () => {
  test("yesterday by the project's zone, not by UTC", () => {
    // 22:30 UTC on the 15th is 00:30 on the 16th in Warsaw (CEST).
    expect(syncPlans.windowStart("Europe/Warsaw", new Date("2026-10-15T22:30:00Z"))).toBe(
      "2026-10-15",
    );
    expect(syncPlans.windowStart("UTC", new Date("2026-10-15T22:30:00Z"))).toBe("2026-10-14");
    expect(syncPlans.windowStart("America/New_York", new Date("2026-10-16T02:00:00Z"))).toBe(
      "2026-10-14",
    );
  });
});

describe("S3-S1: the window of the plan", () => {
  let cursor: string | null = null;

  test("560 planned visits of the window come in two pages of at most 500", async () => {
    const all = await pullAll();
    expect(all.pages.map((p) => [p.records.length, p.has_more])).toEqual([
      [PAGE_SIZE, true],
      [OUTLETS * DAYS - PAGE_SIZE, false],
    ]);
    // Today (Thursday 15th) … today + 7: the expansion never writes the past.
    expect(dates(all.records)).toEqual([
      "2026-10-15",
      "2026-10-16",
      "2026-10-17",
      "2026-10-18",
      "2026-10-19",
      "2026-10-20",
      "2026-10-21",
      "2026-10-22",
    ]);
    expect(new Set(all.records.map((r) => r.id)).size).toBe(OUTLETS * DAYS);
    const first = await outletId(1);
    expect(all.records.find((r) => r.outlet_id === first && r.date === "2026-10-15")).toEqual({
      id: expect.any(String),
      user_id: USERS.fieldWorker.id,
      outlet_id: first,
      date: "2026-10-15",
      template_key: null,
      position: null,
      active: true,
    });
    // Nothing more after the last page.
    const again = await page("plans", all.cursor);
    expect(again).toMatchObject({ records: [], has_more: false, scope_changed: false });
    cursor = all.cursor;
  });

  test("a rule change comes in the next pull, and only it", async () => {
    const outlet = await outletId(1);
    const res = await admin("PATCH", `/projects/${P}/plan-rules/${await ruleOf(outlet)}`, {
      weekdays: [1],
      position: 3,
    });
    expect(res.statusCode).toBe(200);
    const next = await pullAll("plans", cursor);
    expect(next.scopeChanged).toBe(false);
    // Monday 19th stays planned with the new position; every other day of the outlet goes.
    expect(next.records.map((r) => [r.outlet_id, r.date, r.active, r.position])).toEqual(
      expect.arrayContaining([[outlet, "2026-10-19", true, 3]]),
    );
    expect(next.records.filter((r) => !r.active).map((r) => r.date)).toEqual(
      expect.arrayContaining(["2026-10-15", "2026-10-22"]),
    );
    expect(next.records).toHaveLength(DAYS);
    expect(next.records.every((r) => r.outlet_id === outlet)).toBe(true);
    cursor = next.cursor;
  });

  test("the next day moves the window without a re-download", async () => {
    await nextDay(); // Friday 16th: the window is 15th … 23rd
    const next = await pullAll("plans", cursor);
    expect(next.scopeChanged).toBe(false);
    // Only the new last day; the Monday-only outlet has no Friday.
    expect(dates(next.records)).toEqual(["2026-10-23"]);
    expect(next.records).toHaveLength(OUTLETS - 1);
    cursor = next.cursor;

    await nextDay(); // Saturday 17th: yesterday is the 16th, the 15th left the window
    const fresh = await pullAll();
    expect(dates(fresh.records)[0]).toBe("2026-10-16");
    expect(dates(fresh.records).at(-1)).toBe("2026-10-24");
    const incremental = await pullAll("plans", cursor);
    expect(incremental.scopeChanged).toBe(false);
    expect(dates(incremental.records)).toEqual(["2026-10-24"]);
    cursor = incremental.cursor;
  });

  test("a deactivated outlet takes its planned visits away; a returned one brings them back", async () => {
    const outlet = await outletId(2);
    const off = await admin("PATCH", `/projects/${P}/outlets/${outlet}`, { active: false });
    expect(off.statusCode).toBe(200);
    const changed = await page("plans", cursor);
    expect(changed).toEqual({
      records: [],
      next_cursor: null,
      has_more: false,
      scope_changed: true,
    });
    const without = await pullAll();
    expect(without.records.some((r) => r.outlet_id === outlet)).toBe(false);
    expect(without.records.length).toBeGreaterThan(0);
    // The outlet itself still comes, deactivated: the device keeps it for visits already made.
    const outlets = await pullAll<{ id: string; active: boolean }>("outlets");
    expect(outlets.records.find((r) => r.id === outlet)?.active).toBe(false);

    const on = await admin("PATCH", `/projects/${P}/outlets/${outlet}`, { active: true });
    expect(on.statusCode).toBe(200);
    expect((await page("plans", without.cursor)).scope_changed).toBe(true);
    const back = await pullAll();
    expect(back.records.filter((r) => r.outlet_id === outlet && r.active).length).toBeGreaterThan(
      0,
    );
    cursor = back.cursor;
  });
});

describe("ADR-0041 п. 3: an outlet of the plan without an assignment", () => {
  test("is in stream outlets while it has planned visits in the window", async () => {
    const outlet = await outletId(3);
    const before = await pullAll<{ id: string }>("outlets");
    expect(before.records.map((r) => r.id)).toContain(outlet);
    const removed = await admin("POST", `/projects/${P}/assignments/remove`, {
      outlet_ids: [outlet],
    });
    expect(removed.statusCode).toBe(200);
    // The assignment changed: re-download; the outlet still comes through the plan.
    expect((await page("outlets", before.cursor)).scope_changed).toBe(true);
    const planned = await pullAll<{ id: string }>("outlets");
    expect(planned.records.map((r) => r.id)).toContain(outlet);
    expect(planned.records).toHaveLength(OUTLETS);
    expect((await page("outlets", planned.cursor)).scope_changed).toBe(false);

    // The plan of the outlet goes: today and later at once, yesterday leaves with the window.
    const res = await admin("PATCH", `/projects/${P}/plan-rules/${await ruleOf(outlet)}`, {
      active: false,
    });
    expect(res.statusCode).toBe(200);
    expect((await page("outlets", planned.cursor)).scope_changed).toBe(false);
    await nextDay();
    await nextDay();
    expect((await page("outlets", planned.cursor)).scope_changed).toBe(true);
    const after = await pullAll<{ id: string }>("outlets");
    expect(after.records.map((r) => r.id)).not.toContain(outlet);
    expect(after.records).toHaveLength(OUTLETS - 1);
  });
});

describe("ADR-0019 п. 1: a concurrent writer never makes a pull skip planned visits", () => {
  test("a plan write held open, a rule change waits; a pull between them misses nothing", async () => {
    const before = await pullAll();
    const outlet = await outletId(4);
    // Another outlet's row: the rule change below must not be the one that moves it. The row of
    // the lowest change_seq is a past day, which no expansion rewrites.
    const target = before.records.find((r) => r.active && r.outlet_id !== outlet);
    if (!target) throw new Error("no planned visit");
    const release = gate();
    const started = gate();
    const appDb = createAppDatabase(h.db.appUrl);
    const ctx = { tenantId: IDS.tenant, projectId: P, userId: USERS.projectAdmin.id };
    const held = appDb
      .withContext(ctx, async (tx) => {
        await lockChangeSeq(tx, P);
        await tx.execute(sql`UPDATE visit_plan SET position = 7 WHERE id = ${target.id}`);
        started.open();
        await release.opened;
      })
      .finally(() => appDb.close());
    await started.opened;
    const change = admin("PATCH", `/projects/${P}/plan-rules/${await ruleOf(outlet)}`, {
      position: 1,
    });
    expect(await settles(change)).toBe(false);
    // The daily expansion takes the same lock first (ADR-0039 п. 5).
    const daily = h.plans.expandAll();
    expect(await settles(daily)).toBe(false);
    const between = await page("plans", before.cursor);
    expect(between.records).toEqual([]);
    release.open();
    await held;
    expect((await change).statusCode).toBe(200);
    expect(await daily).toBe(0);
    const after = await pullAll("plans", between.next_cursor);
    expect(after.records.find((r) => r.id === target.id)?.position).toBe(7);
    const moved = after.records.filter((r) => r.outlet_id === outlet);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved.every((r) => r.position === 1)).toBe(true);
  });
});

describe("ADR-0041 п. 3: the assortment of an outlet of the plan without an assignment", () => {
  test("comes in outlet_assortment after the assignment is removed", async () => {
    const [planned, assigned] = [await outletId(5), await outletId(6)];
    // A matrix of the current config version with one SKU at both outlets.
    await query(
      h.db.ownerUrl,
      `WITH p AS (
         INSERT INTO product (tenant_id, project_id, external_code, name)
         VALUES ($1, $2, 'P-1', 'Product 1') RETURNING id),
       l AS (
         INSERT INTO product_list (tenant_id, project_id, key, name, kind)
         VALUES ($1, $2, 'core', 'Core', 'matrix') RETURNING id)
       INSERT INTO outlet_assortment (tenant_id, project_id, list_id, outlet_id, product_id)
       SELECT $1, $2, l.id, o, p.id FROM p, l, unnest($3::uuid[]) AS o`,
      [IDS.tenant, P, [planned, assigned]],
    );
    const document = {
      schema_version: 2,
      templates: [
        {
          key: "main",
          blocks: [
            { key: "sku", repeat: { mode: "per_product", product_list: "core" }, questions: [] },
          ],
        },
      ],
    };
    await query(
      h.db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, 2, $3, $4)`,
      [IDS.tenant, P, JSON.stringify(document), USERS.projectAdmin.id],
    );
    await query(
      h.db.ownerUrl,
      `UPDATE project SET current_config_version_id =
         (SELECT id FROM config_version WHERE project_id = $1 AND version = 2) WHERE id = $1`,
      [P],
    );
    type Row = { outlet_id: string; active: boolean };
    const before = await pullAll<Row>("outlet_assortment");
    expect(before.records.map((r) => r.outlet_id).sort()).toEqual([planned, assigned].sort());

    const removed = await admin("POST", `/projects/${P}/assignments/remove`, {
      outlet_ids: [planned],
    });
    expect(removed.statusCode).toBe(200);
    expect((await page("outlet_assortment", before.cursor)).scope_changed).toBe(true);
    // Still in the scope through the plan: its assortment comes with the re-download.
    const after = await pullAll<Row>("outlet_assortment");
    expect(after.records.map((r) => r.outlet_id).sort()).toEqual([planned, assigned].sort());
    expect((await page("outlet_assortment", after.cursor)).scope_changed).toBe(false);
  });
});

describe("settings in pull (ADR-0041 п. 4)", () => {
  test("cancellation reasons, correction window and reminder time of the project", async () => {
    await query(
      h.db.ownerUrl,
      "UPDATE cancel_reason SET active = false WHERE project_id = $1 AND key = 'no_access'",
      [P],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO cancel_reason (tenant_id, project_id, key, name)
       VALUES ($1, $2, 'rain', 'heavy rain')`,
      [IDS.tenant, P],
    );
    await query(
      h.db.ownerUrl,
      `UPDATE project SET edit_window_hours = 6, sync_reminder_time = '18:30' WHERE id = $1`,
      [P],
    );
    const res = await pull(tokens.worker, {});
    expect(res.json().settings).toEqual({
      mark_rest_on_shelf: false,
      edit_window_hours: 6,
      sync_reminder_time: "18:30",
      price_hint: false,
      messenger_enabled: false,
      location_log_enabled: false,
      timezone: "Europe/Warsaw",
      orders: {
        enabled: false,
        allow_price_list_edit: false,
        allow_warehouse_edit: true,
        discount_edit: false,
        delivery_type_enabled: false,
        promo_enabled: false,
        vat_rate: null,
      },
      cancel_reasons: [
        { key: "rain", name: "heavy rain", active: true },
        { key: "no_access", name: "No access", active: false },
        { key: "outlet_closed", name: "Outlet closed", active: true },
        { key: "started_by_mistake", name: "Started by mistake", active: true },
      ],
    });
    // Project B keeps its own settings.
    const b = await pull(tokens.workerB, {}, B.project);
    expect(b.json().settings).toEqual({
      mark_rest_on_shelf: false,
      edit_window_hours: 0,
      sync_reminder_time: "19:00",
      price_hint: false,
      messenger_enabled: false,
      location_log_enabled: false,
      timezone: "Europe/Berlin",
      orders: {
        enabled: false,
        allow_price_list_edit: false,
        allow_warehouse_edit: true,
        discount_edit: false,
        delivery_type_enabled: false,
        promo_enabled: false,
        vat_rate: null,
      },
      cancel_reasons: [
        { key: "no_access", name: "No access", active: true },
        { key: "outlet_closed", name: "Outlet closed", active: true },
        { key: "started_by_mistake", name: "Started by mistake", active: true },
      ],
    });
  });
});

describe("isolation", () => {
  test("each worker gets only the plan of their own project", async () => {
    // The daily expansion runs over every project: B's rule fills B's window.
    const b = await pullAll("plans", null, tokens.workerB, B.project);
    expect(b.records.length).toBeGreaterThan(0);
    expect(new Set(b.records.map((r) => r.outlet_id))).toEqual(new Set([OUTLET.b]));
    const a = await pullAll();
    expect(a.records.some((r) => r.outlet_id === OUTLET.b)).toBe(false);
  });

  test("RLS alone hides other projects' planned visits", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      // The context of project A with the id of B's worker: as if the check in code had a bug.
      const asA = { tenantId: IDS.tenant, projectId: P, userId: B.worker.id };
      await appDb.withContext(asA, async (tx) => {
        expect(await syncPlans.outletIds(tx, [B.worker.id], "2000-01-01")).toEqual([]);
        expect(await syncPlans.page(tx, [B.worker.id], "2000-01-01", [], 0, 10)).toEqual([]);
        expect(await syncOutlets.inactive(tx, [OUTLET.b])).toEqual([]);
      });
    } finally {
      await appDb.close();
    }
  });
});
