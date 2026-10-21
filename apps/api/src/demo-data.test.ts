// Tasks 1.12, 2.15, 3.15 and 4.13: the demo set (demo/) goes through the imports of outlets (1.5),
// SKU and lists (2.5), the plan rules (3.2), the publication of the visit template (2.8), the users
// (4.2, 4.3) and the tasks of the supervisor (4.9) over the admin API against a migrated Postgres, in
// the order of demo/README.md, as on staging.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DEVICE, type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { SURFACES } from "./app.ts";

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

beforeAll(async () => {
  h = await harness();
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

describe("demo SKU and lists", () => {
  test("150 SKU with brand, category and volume import without errors", async () => {
    const res = await importInto("/products/import", "products.csv");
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
