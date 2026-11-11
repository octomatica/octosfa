// S2-S1, S2-3, S2-11 (API part; task 2.6, ADR-0031): streams `products`, `product_lists`,
// `outlet_assortment` and the project settings of the mobile pull against Postgres in a container;
// scopes by the current config version and by assignments; RLS as the second line; no lost rows
// under a concurrent import (ADR-0031 п. 6).
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { syncProducts } from "../catalog/index.ts";
import { ProductRepository } from "../catalog/product-repository.ts";
import { CatalogRepository } from "../catalog/repository.ts";
import { encodeCursor } from "./cursor.ts";
import {
  assortmentScope,
  fingerprint,
  listsScope,
  PAGE_SIZE,
  STREAM_VERSIONS,
  type StreamName,
} from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const PRODUCTS = 1200;
/** SKU of the Warsaw rule of the matrix: 2 assigned Warsaw outlets × 300 + 1 SKU in Krakow. */
const WARSAW_SKU = 300;

const sku = (n: number) => `P-${String(n).padStart(4, "0")}`;

/** A visit config document whose per_product blocks refer to `lists` (ADR-0031 п. 1). */
const documentWith = (lists: string[], template = "main") => ({
  schema_version: 2,
  templates: [
    {
      key: template,
      blocks: [
        { key: "intro", repeat: { mode: "single" }, questions: [] },
        ...lists.map((list) => ({
          key: `b_${list}`,
          repeat: { mode: "per_product", product_list: list },
          questions: [],
        })),
      ],
    },
  ],
});

async function seed(db: TestDatabase) {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO product (tenant_id, project_id, external_code, name, brand, attributes)
     SELECT $1, $2, 'P-' || lpad(n::text, 4, '0'), 'Product ' || n, 'Brand',
            CASE WHEN n % 2 = 0 THEN '{"size":"1l"}'::jsonb ELSE '{}' END
       FROM generate_series(1, $3::int) AS n`,
    [IDS.tenant, P, PRODUCTS],
  );
  // S-1, S-2 in Warsaw and S-3 in Krakow are assigned to the field worker; S-4 in Warsaw is not.
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (tenant_id, project_id, external_code, name, city, timezone)
     VALUES ($1, $2, 'S-1', 'Shop 1', 'Warsaw', 'Europe/Warsaw'),
            ($1, $2, 'S-2', 'Shop 2', 'Warsaw', 'Europe/Warsaw'),
            ($1, $2, 'S-3', 'Shop 3', 'Krakow', 'Europe/Warsaw'),
            ($1, $2, 'S-4', 'Shop 4', 'Warsaw', 'Europe/Warsaw')`,
    [IDS.tenant, P],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id)
     SELECT tenant_id, project_id, $2, id FROM outlet
      WHERE project_id = $1 AND external_code IN ('S-1', 'S-2', 'S-3')`,
    [P, USERS.fieldWorker.id],
  );
  // Tenant B: one SKU, a static list its current version refers to, the worker's outlet assigned.
  await query(
    db.ownerUrl,
    `INSERT INTO product (tenant_id, project_id, external_code, name)
     VALUES ($1, $2, 'B-SKU', 'B product')`,
    [B.tenant, B.project],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO product_list (tenant_id, project_id, key, name, kind)
     VALUES ($1, $2, 'core', 'B core', 'static')`,
    [B.tenant, B.project],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO product_list_item (tenant_id, project_id, list_id, product_id)
     SELECT l.tenant_id, l.project_id, l.id, p.id FROM product_list l, product p
      WHERE l.project_id = $1 AND p.project_id = $1`,
    [B.project],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)`,
    [B.tenant, B.project, B.worker.id, OUTLET.b],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 2, $3, $4)`,
    [B.tenant, B.project, JSON.stringify(documentWith(["core"])), USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `UPDATE project SET current_config_version_id =
       (SELECT id FROM config_version WHERE project_id = $1 AND version = 2) WHERE id = $1`,
    [B.project],
  );
  // A list of the other project of tenant A with the same key: never in project A's streams.
  await query(
    db.ownerUrl,
    `INSERT INTO product_list (tenant_id, project_id, key, name, kind)
     VALUES ($1, $2, 'core', 'Other project core', 'matrix')`,
    [IDS.tenant, IDS.otherProject],
  );
}

let h: Harness;
const tokens = { worker: "", workerB: "", admin: "", mobileAdminToken: "" };
const lists = { core: "", promo: "", unused: "" };
let nextVersion = 2;

beforeAll(async () => {
  h = await harness(undefined, { seed });
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  tokens.workerB = await mobileToken(h, B.worker.email);
  const login = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  tokens.admin = login.json().access_token;
  lists.core = await createList("core", "matrix");
  lists.promo = await createList("promo", "static");
  lists.unused = await createList("unused", "static");
  await importList(lists.core, [
    "product_code,city",
    ...Array.from({ length: WARSAW_SKU }, (_, i) => `${sku(i + 1)},Warsaw`),
    `${sku(WARSAW_SKU + 1)},Krakow`,
  ]);
  await importList(lists.promo, ["product_code", sku(5), sku(2), sku(10)]);
  await importList(lists.unused, ["product_code", sku(7)]);
});

afterAll(async () => {
  await h?.close();
});

const csvBase64 = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");

function admin(method: "GET" | "POST" | "PATCH", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${ADMIN}${url}`,
    headers: { authorization: `Bearer ${tokens.admin}` },
    ...(payload ? { payload } : {}),
  });
}

async function createList(key: string, kind: "static" | "matrix"): Promise<string> {
  const res = await admin("POST", `/projects/${P}/product-lists`, { key, name: key, kind });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}

async function importList(listId: string, lines: string[]) {
  const res = await admin("POST", `/projects/${P}/product-lists/${listId}/import`, {
    format: "csv",
    content_base64: csvBase64(lines),
  });
  expect(res.statusCode).toBe(200);
  expect(res.json().errors).toEqual([]);
  return res.json();
}

async function importProducts(lines: string[]) {
  const res = await admin("POST", `/projects/${P}/products/import`, {
    format: "csv",
    content_base64: csvBase64(lines),
  });
  expect(res.statusCode).toBe(200);
  expect(res.json().errors).toEqual([]);
}

/** Publishes a new version of project A referring to `refs` and makes it current. */
async function publish(refs: string[], template = "main"): Promise<number> {
  const version = nextVersion++;
  await query(
    h.db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, $3, $4, $5)`,
    [IDS.tenant, P, version, JSON.stringify(documentWith(refs, template)), USERS.projectAdmin.id],
  );
  await query(
    h.db.ownerUrl,
    `UPDATE project SET current_config_version_id =
       (SELECT id FROM config_version WHERE project_id = $1 AND version = $2) WHERE id = $1`,
    [P, version],
  );
  return version;
}

interface Page<R = Record<string, unknown>> {
  records: R[];
  next_cursor: string | null;
  has_more: boolean;
  scope_changed: boolean;
}

function pull(token: string, streams: object, project = P) {
  return h.app.inject({
    method: "POST",
    url: `${MOBILE}/projects/${project}/sync/pull`,
    headers: { authorization: `Bearer ${token}` },
    payload: { streams },
  });
}

async function page<R = Record<string, unknown>>(
  stream: StreamName,
  cursor: string | null,
  o: { token?: string; project?: string } = {},
): Promise<Page<R>> {
  const res = await pull(o.token ?? tokens.worker, { [stream]: { cursor } }, o.project);
  expect(res.statusCode).toBe(200);
  return res.json().streams[stream];
}

/** Pulls `stream` until `has_more` is false; the pages and the final cursor. */
async function pullAll<R = Record<string, unknown>>(
  stream: StreamName,
  cursor: string | null = null,
  o: { token?: string; project?: string } = {},
) {
  const pages: Page<R>[] = [];
  let next = cursor;
  for (;;) {
    const p = await page<R>(stream, next, o);
    pages.push(p);
    if (p.scope_changed) return { pages, cursor: null, records: [] as R[] };
    next = p.next_cursor;
    if (!p.has_more) break;
  }
  return { pages, cursor: next, records: pages.flatMap((p) => p.records) };
}

interface ProductRecord {
  id: string;
  external_code: string;
  active: boolean;
  [key: string]: unknown;
}

interface ListRecord {
  id: string;
  key: string;
  kind: string;
  product_ids: string[];
  [key: string]: unknown;
}

interface AssortmentRecord {
  id: string;
  list_id: string;
  outlet_id: string;
  product_id: string;
  active: boolean;
}

async function ids(table: "product" | "outlet", codes: string[]): Promise<string[]> {
  const rows = await query<{ id: string; code: string }>(
    h.db.ownerUrl,
    `SELECT id, external_code AS code FROM ${table} WHERE project_id = $1 AND external_code = ANY($2)`,
    [P, codes],
  );
  return codes.map((c) => {
    const row = rows.find((r) => r.code === c);
    if (!row) throw new Error(`no ${table} ${c}`);
    return row.id;
  });
}

const SCOPE_CHANGED = { records: [], next_cursor: null, has_more: false, scope_changed: true };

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

describe("fingerprints (ADR-0031 п. 5)", () => {
  test("first 6 bytes of SHA-256: below 2^48, stable, order of ids does not matter", () => {
    const f = fingerprint("a,b");
    expect(Number.isSafeInteger(f)).toBe(true);
    expect(f).toBeLessThan(2 ** 48);
    expect(fingerprint("a,b")).toBe(f);
    expect(fingerprint("b,a")).not.toBe(f);
    expect(listsScope(["b", "a"])).toBe(listsScope(["a", "b"]));
    expect(listsScope(["a"])).not.toBe(listsScope(["a", "b"]));
    expect(assortmentScope(7, ["b", "a"])).toBe(assortmentScope(7, ["a", "b"]));
    expect(assortmentScope(7, ["a"])).not.toBe(assortmentScope(8, ["a"]));
  });
});

describe("nothing published: no needed lists (ADR-0031 п. 1)", () => {
  test("lists and assortment are empty and keep their cursor; SKU still come", async () => {
    const res = await pull(tokens.worker, {
      products: { cursor: null },
      product_lists: null,
      outlet_assortment: { cursor: null },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.config_version).toBeNull();
    expect(Object.keys(body.streams).sort()).toEqual(["outlet_assortment", "products"]);
    expect(body.streams.products.records).toHaveLength(PAGE_SIZE);
    expect(body.streams.outlet_assortment).toEqual({
      records: [],
      next_cursor: expect.any(String),
      has_more: false,
      scope_changed: false,
    });
    const listsPage = await page("product_lists", null);
    expect(listsPage.records).toEqual([]);
    expect((await page("product_lists", listsPage.next_cursor)).scope_changed).toBe(false);
  });
});

describe("S2-S1: SKU, lists and assortment come by pages", () => {
  let productsCursor: string | null = null;
  let listsCursor: string | null = null;
  let assortmentCursor: string | null = null;
  let firstProducts: Page<ProductRecord>[] = [];

  beforeAll(async () => {
    await publish(["core", "promo"]);
  });

  test("products: every SKU of the project in pages of at most 500", async () => {
    const all = await pullAll<ProductRecord>("products");
    firstProducts = all.pages;
    expect(all.pages.map((p) => p.records.length)).toEqual([PAGE_SIZE, PAGE_SIZE, 200]);
    expect(all.pages.map((p) => p.has_more)).toEqual([true, true, false]);
    expect(new Set(all.records.map((r) => r.id)).size).toBe(PRODUCTS);
    expect(all.records.find((r) => r.external_code === sku(2))).toEqual({
      id: expect.any(String),
      external_code: sku(2),
      name: "Product 2",
      brand: "Brand",
      category: null,
      attributes: { size: "1l" },
      weight_kg: "0.000",
      vat_rate: null,
      active: true,
    });
    productsCursor = all.cursor;
  });

  test("the same cursor gives the same page again", async () => {
    const again = await page("products", firstProducts[0]?.next_cursor ?? null);
    expect(again).toEqual(firstProducts[1]);
  });

  test("product_lists: the lists the current version refers to, with the static members", async () => {
    const all = await pullAll<ListRecord>("product_lists");
    expect(all.pages).toHaveLength(1);
    const [p2, p5, p10] = await ids("product", [sku(2), sku(5), sku(10)]);
    expect(all.records.sort((a, b) => a.key.localeCompare(b.key))).toEqual([
      {
        id: lists.core,
        key: "core",
        name: "core",
        kind: "matrix",
        active: true,
        product_ids: [],
      },
      {
        id: lists.promo,
        key: "promo",
        name: "promo",
        kind: "static",
        active: true,
        product_ids: [p2, p5, p10].sort(),
      },
    ]);
    listsCursor = all.cursor;
  });

  test("outlet_assortment: matrix rows of the assigned outlets only, in pages", async () => {
    const all = await pullAll<AssortmentRecord>("outlet_assortment");
    expect(all.pages.map((p) => p.records.length)).toEqual([PAGE_SIZE, 2 * WARSAW_SKU + 1 - 500]);
    const [s1, s2, s3, s4] = await ids("outlet", ["S-1", "S-2", "S-3", "S-4"]);
    const byOutlet = (id: string | undefined) => all.records.filter((r) => r.outlet_id === id);
    expect(byOutlet(s1)).toHaveLength(WARSAW_SKU);
    expect(byOutlet(s2)).toHaveLength(WARSAW_SKU);
    expect(byOutlet(s3)).toHaveLength(1);
    expect(byOutlet(s4)).toEqual([]);
    expect(all.records.every((r) => r.list_id === lists.core && r.active)).toBe(true);
    const [krakowSku] = await ids("product", [sku(WARSAW_SKU + 1)]);
    expect(byOutlet(s3)[0]).toEqual({
      id: expect.any(String),
      list_id: lists.core,
      outlet_id: s3,
      product_id: krakowSku,
      active: true,
    });
    assortmentCursor = all.cursor;
  });

  test("nothing changed: the last cursors give empty pages", async () => {
    for (const [stream, cursor] of [
      ["products", productsCursor],
      ["product_lists", listsCursor],
      ["outlet_assortment", assortmentCursor],
    ] as const) {
      expect(await page(stream, cursor)).toEqual({
        records: [],
        next_cursor: cursor,
        has_more: false,
        scope_changed: false,
      });
    }
  });

  test("a deactivated SKU comes again with active = false, and leaves list and assortment", async () => {
    await importProducts(["external_code,name,active", `${sku(10)},Product 10,false`]);
    const products = await pullAll<ProductRecord>("products", productsCursor);
    expect(products.records.map((r) => [r.external_code, r.active])).toEqual([[sku(10), false]]);
    productsCursor = products.cursor;
    // ADR-0030 п. 3: the static list keeps it, the device drops it by the products stream.
    const listsPage = await pullAll<ListRecord>("product_lists", listsCursor);
    expect(listsPage.records).toEqual([]);
    const assortment = await pullAll<AssortmentRecord>("outlet_assortment", assortmentCursor);
    const [p10] = await ids("product", [sku(10)]);
    expect(assortment.records.map((r) => [r.product_id, r.active])).toEqual([
      [p10, false],
      [p10, false],
    ]);
    assortmentCursor = assortment.cursor;
  });

  test("a matrix change reaches the device with the next pull, without scope_changed", async () => {
    // Warsaw now has only P-0001…P-0299 and P-0400; Krakow is unchanged.
    await importList(lists.core, [
      "product_code,city",
      ...Array.from({ length: WARSAW_SKU - 1 }, (_, i) => `${sku(i + 1)},Warsaw`),
      `${sku(400)},Warsaw`,
      `${sku(WARSAW_SKU + 1)},Krakow`,
    ]);
    const next = await pullAll<AssortmentRecord>("outlet_assortment", assortmentCursor);
    expect(next.pages.every((p) => !p.scope_changed)).toBe(true);
    const [p300, p400] = await ids("product", [sku(300), sku(400)]);
    const seen = next.records.map((r) => [r.product_id, r.active]);
    expect(seen.filter(([p]) => p === p300)).toEqual([
      [p300, false],
      [p300, false],
    ]);
    expect(seen.filter(([p]) => p === p400)).toEqual([
      [p400, true],
      [p400, true],
    ]);
    expect(next.records).toHaveLength(4);
    assortmentCursor = next.cursor;
  });

  test("a new file of a static list sends the list again with its whole new set", async () => {
    await importList(lists.promo, ["product_code", sku(2), sku(3)]);
    const next = await pullAll<ListRecord>("product_lists", listsCursor);
    const [p2, p3] = await ids("product", [sku(2), sku(3)]);
    expect(next.records.map((r) => [r.key, r.product_ids])).toEqual([["promo", [p2, p3].sort()]]);
    expect(next.pages[0]?.scope_changed).toBe(false);
    listsCursor = next.cursor;
    // The list not referred to by the config is never sent, even when it changes.
    await importList(lists.unused, ["product_code", sku(8)]);
    expect((await page("product_lists", listsCursor)).records).toEqual([]);
  });
});

describe("S2-S1: scope_changed by config version and assignments", () => {
  let cursors: Record<"products" | "product_lists" | "outlet_assortment", string | null>;

  const fresh = async () => ({
    products: (await pullAll("products")).cursor,
    product_lists: (await pullAll("product_lists")).cursor,
    outlet_assortment: (await pullAll("outlet_assortment")).cursor,
  });

  beforeAll(async () => {
    cursors = await fresh();
  });

  test("a publication with the same set of lists keeps every cursor", async () => {
    // Another template, the same lists in another order.
    await publish(["promo", "core", "promo"], "other_template");
    for (const stream of ["products", "product_lists", "outlet_assortment"] as const) {
      expect((await page(stream, cursors[stream])).scope_changed, stream).toBe(false);
    }
  });

  test("a version referring to other lists: scope_changed for lists and assortment, not SKU", async () => {
    await publish(["core"]);
    expect(await page("product_lists", cursors.product_lists)).toEqual(SCOPE_CHANGED);
    expect(await page("outlet_assortment", cursors.outlet_assortment)).toEqual(SCOPE_CHANGED);
    expect((await page("products", cursors.products)).scope_changed).toBe(false);
    const lists2 = await pullAll<ListRecord>("product_lists");
    expect(lists2.records.map((r) => r.key)).toEqual(["core"]);
    // A version without per_product blocks: no lists at all, the scope changes again.
    const before = lists2.cursor;
    await publish([]);
    expect(await page("product_lists", before)).toEqual(SCOPE_CHANGED);
    expect((await pullAll("product_lists")).records).toEqual([]);
    expect((await pullAll("outlet_assortment")).records).toEqual([]);
    await publish(["core", "promo"]);
    cursors = await fresh();
  });

  test("a new assignment: scope_changed for the assortment only; the download has the outlet", async () => {
    const [s4] = await ids("outlet", ["S-4"]);
    const res = await admin("POST", `/projects/${P}/assignments`, {
      user_id: USERS.fieldWorker.id,
      outlet_ids: [s4],
    });
    expect(res.statusCode).toBe(200);
    expect(await page("outlet_assortment", cursors.outlet_assortment)).toEqual(SCOPE_CHANGED);
    expect((await page("product_lists", cursors.product_lists)).scope_changed).toBe(false);
    expect((await page("products", cursors.products)).scope_changed).toBe(false);
    const all = await pullAll<AssortmentRecord>("outlet_assortment");
    // The Warsaw rules have 300 SKU, P-0010 among them is deactivated.
    expect(all.records.filter((r) => r.outlet_id === s4 && r.active)).toHaveLength(WARSAW_SKU - 1);
  });

  test("a removed assignment: scope_changed, and the outlet's rows are gone from the download", async () => {
    const { cursor } = await pullAll("outlet_assortment");
    const [s4] = await ids("outlet", ["S-4"]);
    const res = await admin("POST", `/projects/${P}/assignments/remove`, { outlet_ids: [s4] });
    expect(res.statusCode).toBe(200);
    expect((await page("outlet_assortment", cursor)).scope_changed).toBe(true);
    const all = await pullAll<AssortmentRecord>("outlet_assortment");
    expect(all.records.some((r) => r.outlet_id === s4)).toBe(false);
  });

  test("a cursor that does not decode or of another version: scope_changed, not 400", async () => {
    const { cursor } = await pullAll("products");
    const decoded = JSON.parse(Buffer.from(cursor ?? "", "base64url").toString("utf8"));
    expect(decoded.scope).toBe(0);
    for (const stream of ["products", "product_lists", "outlet_assortment"] as const) {
      for (const bad of [
        "garbage!",
        encodeCursor({ ...decoded, v: STREAM_VERSIONS[stream] + 1 }),
        encodeCursor({ ...decoded, scope: 12345 }),
      ]) {
        expect(await page(stream, bad), `${stream} ${bad}`).toEqual(SCOPE_CHANGED);
      }
    }
  });
});

describe("ADR-0031 п. 6: a concurrent import never makes a pull skip rows", () => {
  const ctx = { tenantId: IDS.tenant, projectId: P, userId: USERS.projectAdmin.id };

  test("SKU import held open, matrix import waits; a pull between them misses nothing", async () => {
    const before = {
      products: (await pullAll("products")).cursor,
      outlet_assortment: (await pullAll("outlet_assortment")).cursor,
    };
    const release = gate();
    const started = gate();
    const appDb = createAppDatabase(h.db.appUrl);
    const held = new ProductRepository(appDb)
      .transaction(ctx, async (tx) => {
        await tx.lockProject();
        const [stored] = (await tx.productsByCode([sku(20)])).values();
        if (!stored) throw new Error("no SKU");
        const { id, externalCode: _code, ...values } = stored;
        await tx.updateProduct(id, { ...values, name: "Renamed while held" });
        started.open();
        await release.opened;
      })
      .finally(() => appDb.close());
    await started.opened;
    // Krakow gets P-0500 in a matrix import through the API: it waits for the held import.
    const matrix = admin("POST", `/projects/${P}/product-lists/${lists.core}/import`, {
      format: "csv",
      content_base64: csvBase64([
        "product_code,city",
        ...Array.from({ length: WARSAW_SKU - 1 }, (_, i) => `${sku(i + 1)},Warsaw`),
        `${sku(400)},Warsaw`,
        `${sku(WARSAW_SKU + 1)},Krakow`,
        `${sku(500)},Krakow`,
      ]),
    });
    expect(await settles(matrix)).toBe(false);
    const between = {
      products: await page("products", before.products),
      outlet_assortment: await page("outlet_assortment", before.outlet_assortment),
    };
    expect(between.products.records).toEqual([]);
    expect(between.outlet_assortment.records).toEqual([]);
    release.open();
    await held;
    expect((await matrix).statusCode).toBe(200);
    const products = await pullAll<ProductRecord>("products", between.products.next_cursor);
    expect(products.records.map((r) => [r.external_code, r.name])).toEqual([
      [sku(20), "Renamed while held"],
    ]);
    const assortment = await pullAll<AssortmentRecord>(
      "outlet_assortment",
      between.outlet_assortment.next_cursor,
    );
    const [p500] = await ids("product", [sku(500)]);
    expect(assortment.records.map((r) => [r.product_id, r.active])).toEqual([[p500, true]]);
  });
});

describe("ADR-0031 п. 6: list and outlet imports never make a pull skip rows", () => {
  const ctx = { tenantId: IDS.tenant, projectId: P, userId: USERS.projectAdmin.id };

  /** Applies incremental records onto a downloaded state, by record id. */
  const merged = <R extends { id: string }>(base: R[], changes: R[]) => {
    const state = new Map(base.map((r) => [r.id, r]));
    for (const r of changes) state.set(r.id, r);
    return [...state.values()].sort((a, b) => a.id.localeCompare(b.id));
  };
  const sorted = <R extends { id: string }>(rows: R[]) =>
    [...rows].sort((a, b) => a.id.localeCompare(b.id));

  test("static list import held open, another one waits; pull product_lists misses nothing", async () => {
    const before = await pullAll<ListRecord>("product_lists");
    const release = gate();
    const started = gate();
    const [p2, p3, p4, p6] = await ids("product", [sku(2), sku(3), sku(4), sku(6)]);
    const appDb = createAppDatabase(h.db.appUrl);
    const held = new ProductRepository(appDb)
      .transaction(ctx, async (tx) => {
        await tx.lockProject();
        await tx.replaceItems(lists.promo, [p2 ?? "", p3 ?? "", p4 ?? ""]);
        started.open();
        await release.opened;
      })
      .finally(() => appDb.close());
    await started.opened;
    const second = admin("POST", `/projects/${P}/product-lists/${lists.promo}/import`, {
      format: "csv",
      content_base64: csvBase64(["product_code", sku(2), sku(3), sku(4), sku(6)]),
    });
    expect(await settles(second)).toBe(false);
    const between = await page<ListRecord>("product_lists", before.cursor);
    expect(between.records).toEqual([]);
    release.open();
    await held;
    expect((await second).statusCode).toBe(200);
    const after = await pullAll<ListRecord>("product_lists", between.next_cursor);
    expect(after.records.map((r) => [r.key, r.product_ids])).toEqual([
      ["promo", [p2, p3, p4, p6].sort()],
    ]);
    const fresh = await pullAll<ListRecord>("product_lists");
    expect(merged(before.records, after.records)).toEqual(sorted(fresh.records));
  });

  test("outlet import held open, another one waits; pull outlet_assortment misses nothing", async () => {
    const before = await pullAll<AssortmentRecord>("outlet_assortment");
    const release = gate();
    const started = gate();
    const appDb = createAppDatabase(h.db.appUrl);
    // S-3 moves to Warsaw in a held transaction; the API import then moves S-1 to Krakow.
    const held = new CatalogRepository(appDb)
      .transaction(ctx, async (tx) => {
        await tx.lockProject();
        const [stored] = (await tx.outletsByCode(["S-3"])).values();
        if (!stored) throw new Error("no outlet S-3");
        const { id, externalCode: _code, ...values } = stored;
        await tx.updateOutlet(id, { ...values, city: "Warsaw" });
        await tx.recomputeAssortment();
        started.open();
        await release.opened;
      })
      .finally(() => appDb.close());
    await started.opened;
    const second = admin("POST", `/projects/${P}/outlets/import`, {
      format: "csv",
      content_base64: csvBase64(["external_code,name,city", "S-1,Shop 1,Krakow"]),
    });
    expect(await settles(second)).toBe(false);
    const between = await page<AssortmentRecord>("outlet_assortment", before.cursor);
    expect(between.records).toEqual([]);
    release.open();
    await held;
    expect((await second).statusCode).toBe(200);
    const after = await pullAll<AssortmentRecord>("outlet_assortment", between.next_cursor);
    expect(after.pages.every((p) => !p.scope_changed)).toBe(true);
    const [s1, s3] = await ids("outlet", ["S-1", "S-3"]);
    expect(after.records.some((r) => r.outlet_id === s1 && !r.active)).toBe(true);
    expect(after.records.some((r) => r.outlet_id === s3 && r.active)).toBe(true);
    const fresh = await pullAll<AssortmentRecord>("outlet_assortment");
    expect(merged(before.records, after.records)).toEqual(sorted(fresh.records));
    // S-3 now has the Warsaw assortment, S-1 the Krakow one.
    const active = (outlet: string | undefined) =>
      fresh.records.filter((r) => r.outlet_id === outlet && r.active).length;
    expect(active(s3)).toBe(WARSAW_SKU - 1);
    expect(active(s1)).toBe(2);
  });
});

describe("settings in pull (ADR-0031 п. 8)", () => {
  test("always in the response, also with no streams; follows the project flag", async () => {
    const first = await pull(tokens.worker, {});
    expect(first.json().settings).toMatchObject({ mark_rest_on_shelf: false });
    const res = await admin("PATCH", `/projects/${P}/settings`, { mark_rest_on_shelf: true });
    expect(res.statusCode).toBe(200);
    const after = await pull(tokens.worker, { products: { cursor: null } });
    expect(after.json().settings).toMatchObject({ mark_rest_on_shelf: true });
    // Another project keeps its own flag.
    expect((await pull(tokens.workerB, {}, B.project)).json().settings).toMatchObject({
      mark_rest_on_shelf: false,
    });
  });
});

describe("access and isolation (S2-11)", () => {
  test("another project is 403; an admin token or none is 401", async () => {
    const streams = { products: { cursor: null } };
    expect((await pull(tokens.worker, streams, B.project)).statusCode).toBe(403);
    expect((await pull(tokens.worker, streams, IDS.otherProject)).statusCode).toBe(403);
    expect((await pull(tokens.admin, streams)).statusCode).toBe(401);
    const none = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      payload: { streams },
    });
    expect(none.statusCode).toBe(401);
  });

  test("tenant B gets only its own SKU, lists and nothing of project A", async () => {
    const o = { token: tokens.workerB, project: B.project };
    const products = await pullAll<ProductRecord>("products", null, o);
    expect(products.records.map((r) => r.external_code)).toEqual(["B-SKU"]);
    const lists2 = await pullAll<ListRecord>("product_lists", null, o);
    expect(lists2.records.map((r) => [r.key, r.kind, r.product_ids])).toEqual([
      ["core", "static", [products.records[0]?.id]],
    ]);
    expect((await pullAll("outlet_assortment", null, o)).records).toEqual([]);
    // Project A's cursor in project B: its list scope is not B's.
    const ofA = (await pullAll("product_lists")).cursor;
    expect((await page("product_lists", ofA, o)).scope_changed).toBe(true);
  });

  test("project A never sees the list of the same key of its tenant's other project", async () => {
    const all = await pullAll<ListRecord>("product_lists");
    expect(all.records.map((r) => r.id).sort()).toEqual([lists.core, lists.promo].sort());
  });

  test("RLS alone hides other projects' SKU, lists and assortment", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const [bList] = await query<{ id: string }>(
        h.db.ownerUrl,
        "SELECT id FROM product_list WHERE project_id = $1",
        [B.project],
      );
      const bLists = [bList?.id ?? ""];
      // The context of project A with B's ids: as if the checks in code had a bug.
      const asA = { tenantId: IDS.tenant, projectId: P, userId: B.worker.id };
      await appDb.withContext(asA, async (tx) => {
        expect(await syncProducts.products(tx, B.project, 0, 10)).toEqual([]);
        expect(await syncProducts.listIds(tx, B.project, ["core"])).toEqual([]);
        expect(await syncProducts.lists(tx, B.project, bLists, 0, 10)).toEqual([]);
        expect(
          await syncProducts.assortment(tx, B.project, B.worker.id, [OUTLET.b], bLists, 0, 10),
        ).toEqual([]);
        // B's ids under A's own project id: the explicit filter alone hides them too.
        expect(await syncProducts.lists(tx, P, bLists, 0, 10)).toEqual([]);
      });
      // Project B's id under tenant A's context: nothing at all.
      const mixed = { tenantId: IDS.tenant, projectId: B.project, userId: B.worker.id };
      await appDb.withContext(mixed, async (tx) => {
        expect(await syncProducts.products(tx, B.project, 0, 10)).toEqual([]);
        expect(await syncProducts.lists(tx, B.project, bLists, 0, 10)).toEqual([]);
      });
    } finally {
      await appDb.close();
    }
  });
});
