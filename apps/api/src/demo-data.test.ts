// Tasks 1.12, 2.15, 3.15, 4.13 and 5.15: the demo set (demo/) goes through the imports of outlets
// (1.5), SKU and lists (2.5), the plan rules (3.2), the publication of the visit template (2.8), the
// users (4.2, 4.3), the tasks of the supervisor (4.9), the question binding of the reports (5.5) and
// two weeks of demo visits (ADR-0077) over the API against a migrated Postgres, in the order of
// demo/README.md, as on staging.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { SURFACES } from "./app.ts";
import { type DemoVisitSummary, seedDemoVisits } from "./demo-visits.ts";
import { type AuthDatabase, openAuthDatabase, operatorTokens } from "./modules/auth/index.ts";
import type { PhotoStorage } from "./modules/visits/index.ts";

const API = SURFACES.admin.prefix;
const demo = (file: string) => readFileSync(resolve(import.meta.dirname, "../../../demo", file));

let h: Harness;
let token = "";
/** Answer to the import of the CSV; both tests of the outlets start from it. */
let csvImport: { statusCode: number; body: unknown };

type Method = "GET" | "POST" | "PUT" | "PATCH";

function callAs(as: string, method: Method, url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload ? { payload } : {}),
  });
}

const call = (method: Method, url: string, payload?: object) => callAs(token, method, url, payload);

const importFile = (file: string, format: "csv" | "xlsx") =>
  call("POST", `/projects/${IDS.project}/outlets/import`, {
    format,
    content_base64: demo(file).toString("base64"),
  });

/**
 * Photo storage in memory: the demo visits (ADR-0077) upload their photos by the links of the API,
 * which here name the key; `complete` reads the size back.
 */
const stored = new Map<string, Uint8Array>();
const memoryStorage: PhotoStorage = {
  async uploadUrl(key, now) {
    return {
      url: `memory:${key}`,
      headers: { "content-type": "image/jpeg" },
      expiresAt: new Date(now.getTime() + 15 * 60_000),
    };
  },
  async putObject(key, body) {
    stored.set(key, body);
  },
  async objectSize(key) {
    return stored.get(key)?.length;
  },
  async deleteObject(key) {
    stored.delete(key);
  },
  async downloadUrl(key, now) {
    return { url: `memory:${key}`, expiresAt: new Date(now.getTime() + 15 * 60_000) };
  },
};

beforeAll(async () => {
  h = await harness(undefined, { storage: memoryStorage });
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  token = res.json().access_token;
  const imported = await importFile("outlets.csv", "csv");
  csvImport = { statusCode: imported.statusCode, body: imported.json() };
});
afterAll(() => h.close());

describe("demo outlets", () => {
  test("the CSV imports without errors: ~300 outlets in one region, some without coordinates", async () => {
    expect(csvImport).toEqual({
      statusCode: 200,
      body: { created: 300, updated: 0, unchanged: 0, errors: [] },
    });

    const rows = await query<{
      name: string;
      region: string;
      latitude: number | null;
      longitude: number | null;
      timezone: string;
    }>(
      h.db.ownerUrl,
      "SELECT name, region, latitude, longitude, timezone FROM outlet WHERE project_id = $1",
      [IDS.project],
    );
    expect(new Set(rows.map((r) => r.region))).toEqual(new Set(["Pomorskie"]));
    // The list on acceptance shows no two equal rows.
    expect(new Set(rows.map((r) => r.name)).size).toBe(300);
    // By coordinates or, without them, the project's zone (ADR-0003): Warsaw either way.
    expect(new Set(rows.map((r) => r.timezone))).toEqual(new Set(["Europe/Warsaw"]));
    const located = rows.filter((r) => r.latitude !== null);
    expect(rows.length - located.length).toBeGreaterThan(10);
    for (const r of located) {
      expect(r.latitude).toBeGreaterThan(53.9);
      expect(r.latitude).toBeLessThan(54.7);
      expect(r.longitude).toBeGreaterThan(16.9);
      expect(r.longitude).toBeLessThan(18.9);
    }

    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key FROM outlet_attribute WHERE project_id = $1 ORDER BY key",
      [IDS.project],
    );
    expect(attributes).toEqual([{ key: "Category" }, { key: "Format" }]);
  });

  test("the XLSX holds the same outlets: nothing changes after the CSV", async () => {
    const res = await importFile("outlets.xlsx", "xlsx");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 0, updated: 0, unchanged: 300, errors: [] });
  });
});

const importInto = (url: string, file: string) =>
  call("POST", `/projects/${IDS.project}${url}`, {
    format: "csv",
    content_base64: demo(file).toString("base64"),
  });

async function createList(key: string, name: string, kind: "static" | "matrix") {
  const res = await call("POST", `/projects/${IDS.project}/product-lists`, { key, name, kind });
  expect(res.statusCode).toBe(201);
  return res.json().id as string;
}

/**
 * `demo/products.csv` without its last column `rrp` (task 5.15): the file of slice 2 that staging
 * imported before.
 */
const productsOfSlice2 = () =>
  demo("products.csv")
    .toString("utf8")
    .split("\n")
    .map((line) => line.replace(/,[^,]*$/, ""))
    .join("\n");

describe("demo SKU and lists", () => {
  test("150 SKU with brand, category and volume import without errors", async () => {
    // Staging first got the file of slice 2; the next test imports the current one over it.
    const res = await call("POST", `/projects/${IDS.project}/products/import`, {
      format: "csv",
      content_base64: Buffer.from(productsOfSlice2()).toString("base64"),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 150, updated: 0, unchanged: 0, errors: [] });

    const page = await call("GET", `/projects/${IDS.project}/products?limit=1`);
    expect(page.json().total).toBe(150);
    expect(page.json().categories).toEqual([
      "Breakfast",
      "Coffee & Tea",
      "Confectionery",
      "Dairy",
      "Energy drinks",
      "Juice",
      "Snacks",
      "Soft drinks",
      "Water",
    ]);
    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key FROM product_attribute WHERE project_id = $1",
      [IDS.project],
    );
    expect(attributes).toEqual([{ key: "volume" }]);
  });

  test("the updated file adds the recommended price rrp to every SKU without errors (5.15)", async () => {
    const res = await importInto("/products/import", "products.csv");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 0, updated: 150, unchanged: 0, errors: [] });
    const again = await importInto("/products/import", "products.csv");
    expect(again.json()).toEqual({ created: 0, updated: 0, unchanged: 150, errors: [] });

    const attributes = await query(
      h.db.ownerUrl,
      "SELECT key FROM product_attribute WHERE project_id = $1 ORDER BY key",
      [IDS.project],
    );
    expect(attributes).toEqual([{ key: "rrp" }, { key: "volume" }]);
    const prices = await query<{ rrp: string }>(
      h.db.ownerUrl,
      "SELECT attributes->>'rrp' AS rrp FROM product WHERE project_id = $1",
      [IDS.project],
    );
    expect(prices).toHaveLength(150);
    // A decimal with a dot: the report «Prices» reads it as a number (ADR-0065).
    for (const { rrp } of prices) {
      expect(rrp).toMatch(/^[0-9]+\.[0-9]{2}$/);
      expect(Number(rrp)).toBeGreaterThan(1);
      expect(Number(rrp)).toBeLessThan(25);
    }
  });

  test("the static list takes its 20 focus SKU", async () => {
    const id = await createList("focus_sku", "Focus SKU", "static");
    const res = await importInto(`/product-lists/${id}/import`, "focus-sku.csv");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ accepted: 20, added: 20, removed: 0, errors: [] });
  });

  test("the matrix «chain × format» gives 30–100 SKU per outlet, by format", async () => {
    const id = await createList("main_matrix", "Main matrix", "matrix");
    const res = await importInto(`/product-lists/${id}/import`, "main-matrix.csv");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ accepted: 221, removed: 0, errors: [] });

    const sizes = await query<{ format: string; chain: string; min: number; max: number }>(
      h.db.ownerUrl,
      `SELECT format, chain, min(n)::int AS min, max(n)::int AS max FROM (
         SELECT o.attributes->>'Format' AS format, coalesce(o.chain, '') AS chain, count(a.*) AS n
         FROM outlet o LEFT JOIN outlet_assortment a ON a.outlet_id = o.id AND a.active
         WHERE o.project_id = $1 GROUP BY o.id
       ) s GROUP BY format, chain ORDER BY format, chain`,
      [IDS.project],
    );
    expect(sizes).toEqual([
      { format: "Convenience", chain: "Corner Daily", min: 60, max: 60 },
      { format: "Convenience", chain: "Nook 24", min: 60, max: 60 },
      { format: "Hypermarket", chain: "Grand Basket", min: 100, max: 100 },
      // Three pilot outlets get two more SKU by their codes.
      { format: "Supermarket", chain: "Family Market", min: 90, max: 90 },
      { format: "Supermarket", chain: "FreshWay", min: 90, max: 92 },
      { format: "Traditional", chain: "", min: 30, max: 30 },
    ]);
  });
});

describe("demo visit template", () => {
  const template = () => JSON.parse(demo("visit-template.json").toString("utf8"));

  async function publish(document: unknown) {
    const draft = await call("GET", `/projects/${IDS.project}/config-draft`);
    const saved = await call("PUT", `/projects/${IDS.project}/config-draft`, {
      revision: draft.json().revision,
      document,
    });
    expect(saved.statusCode).toBe(200);
    return call("POST", `/projects/${IDS.project}/config-draft/publish`, {
      revision: saved.json().revision,
    });
  }

  test("goes over the template of slice 1 that staging has: every question type publishes", async () => {
    // Version 1 — the slice 1 template (photo and yes/no only); its keys keep their types.
    const slice1 = template();
    const [merch] = slice1.templates;
    slice1.templates = [merch];
    delete merch.gps;
    delete merch.duration;
    const kept = [
      "shelf_photo_before",
      "planogram_compliant",
      "pos_materials_present",
      "shelf_photo_after",
    ];
    merch.blocks = merch.blocks
      .filter((b: { key: string }) => ["before", "checks", "after"].includes(b.key))
      .map((b: { questions: { key: string }[] }) => ({
        ...b,
        questions: b.questions.filter((q) => kept.includes(q.key)),
      }));
    expect((await publish(slice1)).statusCode).toBe(201);

    const res = await publish(template());
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ version: 2, previous_version: 1 });
    const versions = await call("GET", `/projects/${IDS.project}/config-versions`);
    expect(versions.json().current_version).toBe(2);

    const current = await call("GET", `/projects/${IDS.project}/config-versions/2`);
    const { templates } = current.json().document;
    type Block = { repeat: { mode: string }; questions: { type: string }[] };
    // Both templates stay allowed outside a plan: the demo outlets are planned, but a visit may still start off-plan.
    expect(
      templates.map((t: { key: string; allow_unplanned: boolean }) => [t.key, t.allow_unplanned]),
    ).toEqual([
      ["merch_visit", true],
      ["focus_check", true],
    ]);
    const types = new Set(
      templates.flatMap((t: { blocks: Block[] }) =>
        t.blocks.flatMap((b) => b.questions.map((q) => q.type)),
      ),
    );
    expect([...types].sort()).toEqual([
      "boolean",
      "date",
      "daterange",
      "money",
      "multiselect",
      "number",
      "photo",
      "select",
      "text",
    ]);
    const perProduct = templates.flatMap(
      (t: { blocks: (Block & { repeat: { product_list?: string } })[] }) =>
        t.blocks.filter((b) => b.repeat.mode === "per_product").map((b) => b.repeat.product_list),
    );
    expect(perProduct).toEqual(["main_matrix", "focus_sku"]);
    // S3-3 on staging: the start of a visit checks the geofence, the duration is flagged.
    expect(
      templates.map((t: { key: string; gps: unknown; duration: unknown }) => [
        t.key,
        t.gps,
        t.duration,
      ]),
    ).toEqual([
      ["merch_visit", { required: true, radius_m: 100 }, { min_minutes: 5, max_minutes: 120 }],
      ["focus_check", { required: true, radius_m: 100 }, { min_minutes: 2, max_minutes: 30 }],
    ]);
  });
});

describe("demo visit plan", () => {
  /** The file names `demo2` by the email of the staging instruction; here it is the fixture's worker. */
  const DEMO2 = "merch@example.com";
  const planFile = () => {
    const text = demo("visit-plan.csv").toString("utf8");
    expect(text.split(DEMO2).length - 1).toBe(15);
    return Buffer.from(text.replaceAll(DEMO2, USERS.fieldWorker.email));
  };
  const importPlan = () =>
    call("POST", `/projects/${IDS.project}/plan-rules/import`, {
      format: "csv",
      content_base64: planFile().toString("base64"),
    });

  test("the weekly route of demo2 over the 15 outlets of Rumia imports without errors", async () => {
    const res = await importPlan();
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 15, deactivated: 0, unchanged: 0, errors: [] });

    const rules = await query<{ city: string; weekdays: number[]; cycle_weeks: number }>(
      h.db.ownerUrl,
      `SELECT o.city, r.weekdays, r.cycle_weeks FROM visit_plan_rule r
       JOIN outlet o ON o.id = r.outlet_id
       WHERE r.project_id = $1 AND r.user_id = $2 AND r.active`,
      [IDS.project, USERS.fieldWorker.id],
    );
    expect(new Set(rules.map((r) => r.city))).toEqual(new Set(["Rumia"]));
    // Monday to Friday: 8 outlets on Monday and Thursday (the day map of S3-10), 7 on Tuesday and
    // Friday, the hypermarket and the supermarkets on Wednesday too; one outlet every other week.
    const perDay = [1, 2, 3, 4, 5, 6, 7].map(
      (day) => rules.filter((r) => r.weekdays.includes(day)).length,
    );
    expect(perDay).toEqual([8, 7, 3, 8, 7, 0, 0]);
    expect(rules.filter((r) => r.cycle_weeks === 2)).toHaveLength(1);

    // The rules assign every outlet of Rumia to demo2 (ADR-0039 п. 4): no separate assignment step.
    const assigned = await query<{ n: number }>(
      h.db.ownerUrl,
      `SELECT count(*)::int AS n FROM outlet o
       JOIN assignment a ON a.outlet_id = o.id AND a.active AND a.user_id = $2
       WHERE o.project_id = $1 AND o.city = 'Rumia'`,
      [IDS.project, USERS.fieldWorker.id],
    );
    expect(assigned).toEqual([{ n: 15 }]);
  });

  test("a repeated import of the same file changes nothing", async () => {
    const res = await importPlan();
    expect(res.json()).toEqual({ created: 0, deactivated: 0, unchanged: 15, errors: [] });
  });

  test("the standard cancel reasons of the project are enough for S3-4", async () => {
    const res = await call("GET", `/projects/${IDS.project}/cancel-reasons`);
    expect(res.statusCode).toBe(200);
    const reasons = res.json();
    expect(reasons.map((r: { key: string; active: boolean }) => [r.key, r.active]).sort()).toEqual([
      ["no_access", true],
      ["outlet_closed", true],
      ["started_by_mistake", true],
    ]);
  });
});

describe("demo team and tasks", () => {
  /** Accounts the staging instruction creates on the screen, by the emails of the plan file. */
  const DEMO4 = { email: "sup.demo@example.com", name: "Demo Supervisor" };
  const DEMO5 = { email: "merch2@example.com", name: "Demo Merch 2" };
  const usersFile = demo("users.csv").toString("base64");
  const importUsers = () =>
    call("POST", `/projects/${IDS.project}/users/import`, {
      format: "csv",
      content_base64: usersFile,
    });
  /** Passwords of the accounts made here, by email: the import's file and the screen's dialog. */
  const passwords = new Map<string, string>();
  const ids = new Map<string, string>();

  async function signIn(email: string): Promise<string> {
    const res = await h.app.inject({
      method: "POST",
      url: `${API}/auth/login`,
      payload: { email, password: passwords.get(email) },
    });
    expect(res.statusCode, res.body).toBe(200);
    return res.json().access_token;
  }

  async function outletId(code: string): Promise<string> {
    const rows = await query<{ id: string }>(
      h.db.ownerUrl,
      "SELECT id FROM outlet WHERE project_id = $1 AND external_code = $2",
      [IDS.project, code],
    );
    expect(rows).toHaveLength(1);
    return rows[0]?.id ?? "";
  }

  test("S4-2: the file of ten staff creates 8, two rows fail with their number", async () => {
    const res = await importUsers();
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ created: 8, joined: 0, updated: 0, unchanged: 0 });
    expect(body.errors.map((e: { row: number; code: string }) => [e.row, e.code])).toEqual([
      [5, "unknown_supervisor"],
      [8, "invalid_role"],
    ]);
    expect(body.credentials).toHaveLength(8);
    for (const c of body.credentials) passwords.set(c.email, c.password);

    const users = await call("GET", `/projects/${IDS.project}/users`);
    const byEmail = new Map<string, { id: string; role: string; supervisor_id: string | null }>(
      users.json().map((u: { email: string }) => [u.email, u]),
    );
    for (const [email, u] of byEmail) ids.set(email, u.id);
    expect(byEmail.get("lead.demo@example.com")).toMatchObject({
      role: "supervisor",
      supervisor_id: null,
    });
    const teamB = [...byEmail.values()].filter(
      (u) => u.supervisor_id === ids.get("sup.other@example.com"),
    );
    expect(teamB.map((u) => u.role)).toEqual(Array(6).fill("field_worker"));
    expect(byEmail.has("merch9@example.com")).toBe(false);
    expect(byEmail.has("boss@example.com")).toBe(false);
  });

  test("S4-U1: the same file again changes nothing and gives no passwords", async () => {
    const body = (await importUsers()).json();
    expect(body).toMatchObject({ created: 0, updated: 0, unchanged: 8, credentials: [] });
    expect(body.errors).toHaveLength(2);
  });

  test("S4-2 on the screen: demo4 below the lead, demo5 and demo2 below demo4, no cycle", async () => {
    for (const [user, supervisor, role] of [
      [DEMO4, "lead.demo@example.com", "supervisor"],
      [DEMO5, DEMO4.email, "field_worker"],
    ] as const) {
      const res = await call("POST", `/projects/${IDS.project}/users`, {
        ...user,
        role,
        supervisor_id: ids.get(supervisor),
      });
      expect(res.statusCode, res.body).toBe(201);
      expect(res.json().existing).toBe(false);
      passwords.set(user.email, res.json().password);
      ids.set(user.email, res.json().user.id);
    }
    // With the password of the dialog the field worker signs in to the app (S4-2).
    const signedIn = await h.app.inject({
      method: "POST",
      url: `${SURFACES.mobile.prefix}/auth/login`,
      payload: { email: DEMO5.email, password: passwords.get(DEMO5.email), device: DEVICE },
    });
    expect(signedIn.statusCode, signedIn.body).toBe(200);
    const moved = await call("PATCH", `/projects/${IDS.project}/users/${USERS.fieldWorker.id}`, {
      supervisor_id: ids.get(DEMO4.email),
    });
    expect(moved.statusCode, moved.body).toBe(200);

    const cycle = await call(
      "PATCH",
      `/projects/${IDS.project}/users/${ids.get("lead.demo@example.com")}`,
      { supervisor_id: ids.get(DEMO4.email) },
    );
    expect(cycle.statusCode).toBe(409);
  });

  test("the plans of demo5 in Reda and of demo8 in Wejherowo import without errors", async () => {
    const res = await call("POST", `/projects/${IDS.project}/plan-rules/import`, {
      format: "csv",
      content_base64: demo("visit-plan-team.csv").toString("base64"),
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ created: 12, deactivated: 0, unchanged: 0, errors: [] });

    const rules = await query<{ email: string; city: string; weekdays: number[] }>(
      h.db.ownerUrl,
      `SELECT u.email, o.city, r.weekdays FROM visit_plan_rule r
       JOIN outlet o ON o.id = r.outlet_id JOIN "user" u ON u.id = r.user_id
       WHERE r.project_id = $1 AND r.active AND u.email <> $2`,
      [IDS.project, USERS.fieldWorker.email],
    );
    const perDay = (email: string) =>
      [1, 2, 3, 4, 5, 6, 7].map(
        (day) => rules.filter((r) => r.email === email && r.weekdays.includes(day)).length,
      );
    expect(perDay(DEMO5.email)).toEqual([5, 5, 5, 5, 5, 0, 0]);
    expect(perDay("merch3@example.com")).toEqual([2, 2, 2, 2, 2, 0, 0]);
    expect(new Set(rules.filter((r) => r.email === DEMO5.email).map((r) => r.city))).toEqual(
      new Set(["Reda"]),
    );
  });

  test("demo4 sets the two demo tasks; the lead sees them, the other team neither sees nor sets", async () => {
    const demo4 = await signIn(DEMO4.email);
    const tasks = [
      {
        items: [{ outlet_id: await outletId("DEMO-0195"), assignee_id: USERS.fieldWorker.id }],
        due_date: "2026-10-15",
        description: "Photograph the new display of the focus SKU",
        photo_required: true,
      },
      {
        items: [{ outlet_id: await outletId("DEMO-0213"), assignee_id: ids.get(DEMO5.email) }],
        due_date: "2026-10-17",
        description: "Check the price tags of the focus SKU",
        photo_required: false,
      },
    ];
    for (const task of tasks) {
      const res = await callAs(demo4, "POST", `/projects/${IDS.project}/tasks`, task);
      expect(res.statusCode, res.body).toBe(201);
    }

    const lead = await signIn("lead.demo@example.com");
    const seen = await callAs(lead, "GET", `/projects/${IDS.project}/tasks`);
    expect(
      seen
        .json()
        .tasks.map((t: { description: string }) => t.description)
        .sort(),
    ).toEqual(tasks.map((t) => t.description).sort());

    const other = await signIn("sup.other@example.com");
    expect((await callAs(other, "GET", `/projects/${IDS.project}/tasks`)).json().tasks).toEqual([]);
    const refused = await callAs(other, "POST", `/projects/${IDS.project}/tasks`, tasks[0]);
    expect(refused.statusCode).toBe(403);
  });
});

describe("slice 5: report questions and two weeks of demo visits", () => {
  test("S5-4: the reports take on_shelf, shelf_price and promo_period themselves, rrp by hand", async () => {
    const before = await call("GET", `/projects/${IDS.project}/report-settings`);
    expect(before.statusCode, before.body).toBe(200);
    const chosen = (body: Record<string, { key: string | null } | boolean>) =>
      Object.fromEntries(
        ["availability", "price", "promo", "rrp"].map((p) => [
          p,
          (body[p] as { key: string | null }).key,
        ]),
      );
    // One fitting question each: the same keys in both templates (ADR-0066 п. 2).
    expect(chosen(before.json())).toEqual({
      availability: "on_shelf",
      price: "shelf_price",
      promo: "promo_period",
      rrp: null,
    });
    const saved = await call("PATCH", `/projects/${IDS.project}/report-settings`, { rrp: "rrp" });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(chosen(saved.json()).rrp).toBe("rrp");
  });

  let platformDb: AuthDatabase;
  afterAll(() => platformDb?.close());

  /** The tool on the API of the harness: its clock, its expansion, tokens of its key. */
  const seed = () => {
    platformDb ??= openAuthDatabase(h.db.platformUrl);
    const tokens = operatorTokens({
      db: platformDb,
      jwtSecret: h.jwtSecret,
      now: h.now,
      logger: { warn: () => {} },
    });
    const realNow = h.now();
    return seedDemoVisits(
      {
        app: h.app,
        clock: { now: h.now, set: (at) => h.advance((at.getTime() - h.now().getTime()) / 1000) },
        expandPlans: () => h.plans.expandAll(),
        async token(email, app) {
          const token = await tokens.issue(email, app);
          if (!token) throw new Error(`no account ${email}`);
          return token;
        },
        async upload(url, headers, body) {
          expect(headers).toEqual({ "content-type": "image/jpeg" });
          stored.set(url.slice("memory:".length), body);
        },
        photos: {
          before: [Buffer.from("before-1"), Buffer.from("before-2")],
          after: [Buffer.from("after")],
          other: [Buffer.from("pos")],
        },
        log: () => {},
      },
      { projectId: IDS.project, adminEmail: USERS.projectAdmin.email, days: 14, seed: "demo" },
      realNow,
    );
  };
  const visitCount = async () =>
    (
      await query<{ n: number }>(
        h.db.ownerUrl,
        "SELECT count(*)::int AS n FROM visit WHERE project_id = $1",
        [IDS.project],
      )
    )[0]?.n;
  /** Active planned visits of today and later: the window the phones see. */
  const window = () =>
    query<{ user_id: string; outlet_id: string; date: string }>(
      h.db.ownerUrl,
      `SELECT user_id, outlet_id, plan_date::text AS date FROM visit_plan
       WHERE project_id = $1 AND active AND plan_date >= '2026-10-15' ORDER BY 1, 2, 3`,
      [IDS.project],
    );

  let first: DemoVisitSummary;
  test("operator tokens: only active accounts, only an app they may sign in to, logged once", async () => {
    platformDb ??= openAuthDatabase(h.db.platformUrl);
    const logged: object[] = [];
    const tokens = operatorTokens({
      db: platformDb,
      jwtSecret: h.jwtSecret,
      now: h.now,
      logger: { warn: (obj: object) => logged.push(obj) },
    });
    const anna = await tokens.issue(USERS.fieldWorker.email, "mobile");
    expect(anna).toBeDefined();
    await tokens.issue(USERS.fieldWorker.email, "mobile");
    // As at sign-in: a project admin has no mobile app, nobody has an unknown email.
    expect(await tokens.issue(USERS.projectAdmin.email, "mobile")).toBeUndefined();
    expect(await tokens.issue("nobody@example.test", "admin")).toBeUndefined();
    await query(h.db.ownerUrl, `UPDATE "user" SET deactivated_at = now() WHERE id = $1`, [
      USERS.observer.id,
    ]);
    try {
      expect(await tokens.issue(USERS.observer.email, "admin")).toBeUndefined();
    } finally {
      await query(h.db.ownerUrl, `UPDATE "user" SET deactivated_at = NULL WHERE id = $1`, [
        USERS.observer.id,
      ]);
    }
    expect(logged).toEqual([
      { event: "auth.operator_token", user_id: USERS.fieldWorker.id, app: "mobile" },
    ]);
  });

  /** Rules of Anna on outlets without a rule: they keep their days. */
  const otherRules = async () => {
    const outlets = await query<{ id: string }>(
      h.db.ownerUrl,
      `SELECT id FROM outlet WHERE project_id = $1
         AND id NOT IN (SELECT outlet_id FROM visit_plan_rule) ORDER BY external_code LIMIT 2`,
      [IDS.project],
    );
    const create = async (outlet: string, body: object) => {
      const res = await call("POST", `/projects/${IDS.project}/plan-rules`, {
        user_id: USERS.fieldWorker.id,
        outlet_id: outlet,
        ...body,
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json().id as string;
    };
    // A one-off visit of last Thursday (its valid_from is the day) and a route from next month.
    const once = await create(outlets[0]?.id ?? "", { weekdays: null, valid_from: "2026-10-20" });
    await query(
      h.db.ownerUrl,
      "UPDATE visit_plan_rule SET valid_from = '2026-10-08', valid_to = '2026-10-08' WHERE id = $1",
      [once],
    );
    const later = await create(outlets[1]?.id ?? "", { weekdays: [1], valid_from: "2026-11-02" });
    await h.plans.expandAll();
    return { once, later, outlet: outlets[0]?.id };
  };
  const validFrom = async (ids: string[]) =>
    (
      await query<{ d: string }>(
        h.db.ownerUrl,
        "SELECT valid_from::text AS d FROM visit_plan_rule WHERE id = ANY($1) ORDER BY id = $2 DESC",
        [ids, ids[0]],
      )
    ).map((r) => r.d);

  test("ADR-0077: the plan of the past two weeks is made, missed and cancelled through the API", async () => {
    const kept = await otherRules();
    const windowBefore = await window();
    const start = h.now();
    first = await seed();
    expect(first.failures).toEqual([]);
    expect(h.now()).toEqual(start);
    expect(first.days[0]).toBe("2026-10-01");
    expect(first.days.at(-1)).toBe("2026-10-14");
    expect(first.workers.sort()).toEqual(
      [USERS.fieldWorker.email, "merch2@example.com", "merch3@example.com"].sort(),
    );
    // Every repeating rule of the three now starts on the first day; the one-off and the later
    // route keep theirs, and the one-off is in the plan of its day.
    expect(first.rulesMoved).toBe(15 + 12);
    expect(first.rulesKept).toBe(2);
    expect(await validFrom([kept.once, kept.later])).toEqual(["2026-10-08", "2026-11-02"]);
    const onceRows = await query(
      h.db.ownerUrl,
      "SELECT 1 FROM visit_plan WHERE outlet_id = $1 AND plan_date = '2026-10-08' AND active",
      [kept.outlet],
    );
    expect(onceRows).toHaveLength(1);
    expect(first.completed).toBeGreaterThan(100);
    expect(first.cancelled).toBeGreaterThan(0);
    expect(first.missed).toBeGreaterThan(0);
    expect(first.unplanned).toBeGreaterThan(0);
    expect(first.photosTaken).toBeGreaterThan(first.completed * 2);
    expect(first.photos).toBe(first.photosTaken);
    const photos = await query<{
      question_key: string;
      source: string;
      status: string;
      size: number;
    }>(
      h.db.ownerUrl,
      `SELECT question_key, source, upload_status AS status, size_bytes AS size FROM photo
       WHERE project_id = $1`,
      [IDS.project],
    );
    expect(photos).toHaveLength(first.photosTaken);
    expect(photos.every((p) => p.status === "uploaded")).toBe(true);
    // «Before» and «after» shelves are told apart; only the POS photo may come from the gallery.
    expect(
      new Set(photos.filter((p) => p.question_key === "shelf_photo_before").map((p) => p.size)),
    ).toEqual(new Set([8]));
    expect(
      new Set(photos.filter((p) => p.source === "gallery").map((p) => p.question_key)),
    ).toEqual(new Set(["pos_photo"]));

    const visits = await query<{
      local_date: string;
      status: string;
      planned: boolean;
      geofence: boolean | null;
      dow: number;
    }>(
      h.db.ownerUrl,
      `SELECT local_date::text, status, visit_plan_id IS NOT NULL AS planned,
              outside_geofence AS geofence, extract(isodow FROM local_date)::int AS dow
       FROM visit WHERE project_id = $1`,
      [IDS.project],
    );
    expect(visits).toHaveLength(first.completed + first.cancelled + first.unplanned);
    expect(visits.every((v) => v.local_date >= "2026-10-01" && v.local_date <= "2026-10-14")).toBe(
      true,
    );
    expect(visits.every((v) => v.dow <= 5)).toBe(true);
    expect(visits.filter((v) => v.planned)).toHaveLength(first.completed + first.cancelled);
    expect(visits.filter((v) => v.status === "cancelled")).toHaveLength(first.cancelled);
    expect(visits.some((v) => v.geofence === true)).toBe(true);
    // The past days got their plan; the missed ones stay without a visit («not done»).
    const pastPlan = await query<{ n: number }>(
      h.db.ownerUrl,
      `SELECT count(*)::int AS n FROM visit_plan p
       WHERE p.project_id = $1 AND p.active AND p.plan_date BETWEEN '2026-10-01' AND '2026-10-14'
         AND NOT EXISTS (SELECT 1 FROM visit v WHERE v.visit_plan_id = p.id)`,
      [IDS.project],
    );
    expect(pastPlan[0]?.n).toBe(first.missed);
    // Every visit went to the reports' outbox (ADR-0062).
    const events = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(DISTINCT payload->>'visit_id')::int AS n FROM rpt_outbox WHERE project_id = $1 AND kind = 'visit_accepted'",
      [IDS.project],
    );
    expect(events[0]?.n).toBe(visits.length);
    // Prices follow the recommended price: within ±15 % of rrp.
    const prices = await query<{ ratio: number }>(
      h.db.ownerUrl,
      `SELECT (a.value #>> '{}')::numeric / (p.attributes->>'rrp')::numeric AS ratio
       FROM answer a JOIN product p ON p.id = a.product_id
       WHERE a.project_id = $1 AND a.question_key = 'shelf_price'`,
      [IDS.project],
    );
    expect(prices.length).toBeGreaterThan(1000);
    for (const { ratio } of prices) {
      expect(Number(ratio)).toBeGreaterThan(0.85);
      expect(Number(ratio)).toBeLessThan(1.15);
    }
    // The window of the phones is as before: the moved clock left no trace in it.
    expect(await window()).toEqual(windowBefore);
  }, 120_000);

  test("a rerun does not send the visits it made: the same day and the next one", async () => {
    const count = await visitCount();
    const again = await seed();
    expect(again.failures).toEqual([]);
    expect(again.rulesMoved).toBe(0);
    expect(again.repeated).toBe(first.completed + first.cancelled + first.unplanned);
    expect(again.existing).toBe(0);
    expect(again.kept).toBe(0);
    // Already uploaded: the API says so, nothing goes up again.
    expect(again.photos).toBe(first.photos);
    expect(await visitCount()).toBe(count);

    // A day later the window moves by a day: the visits made stay as they are (no 409 in the
    // journal of the staff), only the new last day gets its visits.
    const stay = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM visit WHERE project_id = $1 AND local_date >= '2026-10-02'",
      [IDS.project],
    );
    h.advance(24 * 60 * 60);
    const next = await seed();
    expect(next.failures).toEqual([]);
    expect(next.days[0]).toBe("2026-10-02");
    expect(next.rulesMoved).toBe(0);
    expect(next.kept).toBe(0);
    expect(next.existing).toBe(0);
    expect(next.repeated).toBe(stay[0]?.n);
    expect(await visitCount()).toBe(
      (count ?? 0) + next.completed + next.cancelled + next.unplanned - next.repeated,
    );
  }, 180_000);
});
