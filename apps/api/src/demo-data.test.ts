// Tasks 1.12 and 2.15: the demo set (demo/) goes through the imports of outlets (1.5), SKU and lists
// (2.5) and the publication of the visit template (2.8) over the admin API against a migrated
// Postgres, in the order of demo/README.md, as on staging.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { SURFACES } from "./app.ts";

const API = SURFACES.admin.prefix;
const demo = (file: string) => readFileSync(resolve(import.meta.dirname, "../../../demo", file));

let h: Harness;
let token = "";
/** Answer to the import of the CSV; both tests of the outlets start from it. */
let csvImport: { statusCode: number; body: unknown };

function call(method: "GET" | "POST" | "PUT", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });
}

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
    // The app starts a visit only from a template allowed outside a plan (no plans until slice 3).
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
  });
});
