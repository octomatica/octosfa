// S2-2, S2-3, S2-I1, S2-11 (API part): SKU, SKU lists, the matrix and the assortment of outlets over
// the admin API against a migrated Postgres (task 2.5, ADR-0030): access rules in code, RLS under
// sfa_app.
import { createAppDatabase } from "@sfa/db";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { CatalogAccess } from "./index.ts";
import { ProductRepository } from "./product-repository.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;

/** Tenant B with its project, a Project admin and a SKU of its own. */
const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  admin: { id: "0c000000-0000-4000-8000-0000000000b1", email: "pa-b@example.test" },
  product: "0f000000-0000-4000-8000-0000000000b1",
};

/** A list and an outlet of the other project of tenant A (IDS.otherProject). */
const OTHER = {
  list: "0f000000-0000-4000-8000-0000000000a1",
  outlet: "0e000000-0000-4000-8000-0000000000a9",
};

async function seedMore(db: TestDatabase): Promise<void> {
  await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Other Client')", [B.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone) VALUES ($1, $2, 'B Merch', 'Europe/Berlin')`,
    [B.project, B.tenant],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B admin', password_hash FROM "user" WHERE id = $3`,
    [B.admin.id, B.admin.email, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [B.tenant, B.project, B.admin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO product (id, tenant_id, project_id, external_code, name)
     VALUES ($1, $2, $3, 'B-SKU', 'B product'),
            (gen_random_uuid(), $4, $5, 'O-SKU', 'Other project product')`,
    [B.product, B.tenant, B.project, IDS.tenant, IDS.otherProject],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO product_list (id, tenant_id, project_id, key, name, kind)
     VALUES ($1, $2, $3, 'other', 'Other project list', 'static')`,
    [OTHER.list, IDS.tenant, IDS.otherProject],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
     VALUES ($1, $2, $3, 'O-1', 'Other project outlet', 'Europe/Warsaw')`,
    [OTHER.outlet, IDS.tenant, IDS.otherProject],
  );
}

async function token(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`, "utf8");

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "", adminB: "" };

function call(accessToken: string, method: "GET" | "POST", url: string, payload?: object) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${accessToken}` },
    ...(payload ? { payload } : {}),
  });
}

const upload = (url: string, content: Buffer, format: "csv" | "xlsx" = "csv") =>
  call(tokens.projectAdmin, "POST", url, { format, content_base64: content.toString("base64") });

interface ProductBody {
  id: string;
  external_code: string;
  name: string;
  brand: string | null;
  category: string | null;
  attributes: Record<string, string>;
  active: boolean;
}

async function products(q = "") {
  const res = await call(tokens.projectAdmin, "GET", `/projects/${P}/products${q}`);
  expect(res.statusCode).toBe(200);
  return res.json() as {
    total: number;
    products: ProductBody[];
    brands: string[];
    categories: string[];
  };
}

async function createList(key: string, kind: "static" | "matrix"): Promise<string> {
  const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/product-lists`, {
    key,
    name: `List ${key}`,
    kind,
  });
  expect(res.statusCode).toBe(201);
  return res.json().id;
}

const outletIds: Record<string, string> = {};

/** Codes of the SKU of the outlet in the list, as the admin sees them. */
async function assortmentOf(outletCode: string, listKey: string): Promise<string[]> {
  const id = outletIds[outletCode];
  const res = await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets/${id}/assortment`);
  expect(res.statusCode).toBe(200);
  const lists = res.json() as { list: { key: string }; products: ProductBody[] }[];
  return (lists.find((l) => l.list.key === listKey)?.products ?? []).map((p) => p.external_code);
}

const assortmentRows = (listId: string) =>
  query<{ outlet: string; product: string; active: boolean; change_seq: string }>(
    h.db.ownerUrl,
    `SELECT o.external_code AS outlet, p.external_code AS product, a.active, a.change_seq
     FROM outlet_assortment a JOIN outlet o ON o.id = a.outlet_id JOIN product p ON p.id = a.product_id
     WHERE a.list_id = $1 ORDER BY o.external_code, p.external_code`,
    [listId],
  );

const sku = (n: number) => `SKU-${String(n).padStart(2, "0")}`;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => sku(from + i));

beforeAll(async () => {
  h = await harness(undefined, { seed: seedMore });
  tokens.platformAdmin = await token(h, USERS.platformAdmin.email);
  tokens.projectAdmin = await token(h, USERS.projectAdmin.email);
  tokens.observer = await token(h, USERS.observer.email);
  tokens.supervisor = await token(h, USERS.supervisor.email);
  tokens.adminB = await token(h, B.admin.email);

  // Outlets of S2-3: X — chain A, format «super» (an extra attribute); Y — chain A «hyper»; Z — chain B.
  const outlets = await upload(
    `/projects/${P}/outlets/import`,
    csv([
      "external_code,name,chain,channel,format",
      "X,Outlet X,A,retail,super",
      "Y,Outlet Y,A,retail,hyper",
      "Z,Outlet Z,B,retail,super",
    ]),
  );
  expect(outlets.json()).toMatchObject({ created: 3, errors: [] });
  const list = await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets`);
  for (const o of list.json().outlets) outletIds[o.external_code] = o.id;
});
afterAll(() => h.close());

describe("S2-2: import of SKU", () => {
  test("the file is imported: SKU with brand, category and attributes", async () => {
    const lines = ["external_code,name,brand,category,Volume ml"];
    for (let n = 1; n <= 52; n++) {
      lines.push(
        `${sku(n)},Product ${n},${n % 2 ? "Fizz" : "Crunch"},${n % 2 ? "Drinks" : "Snacks"},${n * 10}`,
      );
    }
    const res = await upload(`/projects/${P}/products/import`, csv(lines));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ created: 52, updated: 0, unchanged: 0, errors: [] });

    const page = await products("?limit=2");
    expect(page.total).toBe(52);
    expect(page.brands).toEqual(["Crunch", "Fizz"]);
    expect(page.categories).toEqual(["Drinks", "Snacks"]);
    expect(page.products[0]).toEqual({
      id: expect.any(String),
      external_code: "SKU-01",
      name: "Product 1",
      brand: "Fizz",
      category: "Drinks",
      weight_kg: "0",
      vat_rate: null,
      attributes: { "Volume ml": "10" },
      active: true,
    });
    const attributes = await query<{ key: string }>(
      h.db.ownerUrl,
      "SELECT key FROM product_attribute WHERE project_id = $1",
      [P],
    );
    expect(attributes.map((a) => a.key)).toEqual(["Volume ml"]);
    expect(await martEvents(h.db.ownerUrl, { kind: "product_changed", project: P })).toEqual([
      { kind: "product_changed", project_id: P, payload: {} },
    ]);
  });

  test("search by code or name, filters by brand and category; paging", async () => {
    expect((await products("?search=product%201")).products.map((p) => p.external_code)).toEqual([
      "SKU-01",
      ...range(10, 19),
    ]);
    const crunch = await products("?brand=Crunch&category=Snacks&limit=3&offset=1");
    expect(crunch.total).toBe(26);
    expect(crunch.products.map((p) => p.external_code)).toEqual(["SKU-04", "SKU-06", "SKU-08"]);
    expect((await products("?category=Nope")).total).toBe(0);
  });

  test("again with a changed name and active = false: no duplicates, updated, deactivated", async () => {
    const before = await query<{ external_code: string; change_seq: string }>(
      h.db.ownerUrl,
      "SELECT external_code, change_seq FROM product WHERE project_id = $1 AND external_code IN ('SKU-03', 'SKU-04')",
      [P],
    );
    const res = await upload(
      `/projects/${P}/products/import`,
      csv([
        "external_code,name,active",
        "SKU-01,Product 1 new,",
        "SKU-02,Product 2,false",
        "SKU-03,Product 3,",
        ",No code,",
        "SKU-04,,",
      ]),
    );
    expect(res.json()).toEqual({
      created: 0,
      updated: 2,
      unchanged: 1,
      errors: [
        { row: 5, column: "external_code", code: "required", message: "The SKU code is required" },
        { row: 6, column: "name", code: "required", message: "The SKU name is required" },
      ],
    });
    const page = await products("?limit=200");
    expect(page.total).toBe(52);
    const byCode = new Map(page.products.map((p) => [p.external_code, p]));
    expect(byCode.get("SKU-01")).toMatchObject({ name: "Product 1 new", brand: "Fizz" });
    expect(byCode.get("SKU-02")?.active).toBe(false);
    const after = await query<{ external_code: string; change_seq: string }>(
      h.db.ownerUrl,
      "SELECT external_code, change_seq FROM product WHERE project_id = $1 AND external_code IN ('SKU-03', 'SKU-04')",
      [P],
    );
    expect(after).toEqual(before);

    // Back for the matrix scenarios below.
    await upload(
      `/projects/${P}/products/import`,
      csv(["external_code,name,active", "SKU-02,Product 2,true"]),
    );
  });

  test("weight and VAT: stored as numbers; the same value written otherwise is unchanged", async () => {
    let res = await upload(
      `/projects/${P}/products/import`,
      csv([
        "external_code,name,weight_kg,vat_rate",
        'SKU-05,Product 5,"0,25",10',
        "SKU-06,Product 6,x,",
      ]),
    );
    expect(res.json()).toMatchObject({
      updated: 1,
      errors: [{ row: 3, column: "weight_kg", code: "invalid_number" }],
    });
    const seq = () =>
      query<{ change_seq: string; weight_kg: string; vat_rate: string | null }>(
        h.db.ownerUrl,
        "SELECT change_seq, weight_kg, vat_rate FROM product WHERE project_id = $1 AND external_code = 'SKU-05'",
        [P],
      );
    const [stored] = await seq();
    expect(stored).toMatchObject({ weight_kg: "0.250", vat_rate: "10.00" });
    expect((await products("?search=SKU-05")).products[0]).toMatchObject({
      weight_kg: "0.25",
      vat_rate: "10",
    });

    // «0.250» and «10.00» are the stored values: nothing is written, change_seq stays.
    res = await upload(
      `/projects/${P}/products/import`,
      csv(["external_code,name,weight_kg,vat_rate", "SKU-05,Product 5,0.250,10.00"]),
    );
    expect(res.json()).toMatchObject({ updated: 0, unchanged: 1 });
    expect(await seq()).toEqual([stored]);

    // Empty cells: weight 0, the rate of the project.
    res = await upload(
      `/projects/${P}/products/import`,
      csv(["external_code,name,weight_kg,vat_rate", "SKU-05,Product 5,,"]),
    );
    expect(res.json()).toMatchObject({ updated: 1 });
    expect((await seq())[0]).toMatchObject({ weight_kg: "0.000", vat_rate: null });
  });

  test("XLSX: the first worksheet; numeric codes stay codes", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("SKU");
    sheet.addRow(["external_code", "name", "category"]);
    sheet.addRow(["00777", "Numeric code", "Drinks"]);
    const content = Buffer.from(await workbook.xlsx.writeBuffer());
    const res = await upload(`/projects/${P}/products/import`, content, "xlsx");
    expect(res.json()).toMatchObject({ created: 1, errors: [] });
    expect((await products("?search=00777")).products[0]?.external_code).toBe("00777");
  });

  test("a file that cannot be read: 400 with the reason, nothing imported", async () => {
    const res = await upload(`/projects/${P}/products/import`, csv(["code,name", "A,a"]));
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("Required columns are missing: external_code");
    const notBase64 = await call(tokens.projectAdmin, "POST", `/projects/${P}/products/import`, {
      format: "csv",
      content_base64: "%%%",
    });
    expect(notBase64.statusCode).toBe(400);
  });
});

describe("SKU lists", () => {
  test("created empty; a key is unique in the project and shaped like a config key", async () => {
    const res = await call(tokens.projectAdmin, "POST", `/projects/${P}/product-lists`, {
      key: "core",
      name: "Core assortment",
      kind: "static",
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      id: expect.any(String),
      key: "core",
      name: "Core assortment",
      kind: "static",
      active: true,
      size: 0,
    });
    const again = await call(tokens.projectAdmin, "POST", `/projects/${P}/product-lists`, {
      key: "core",
      name: "Other",
      kind: "matrix",
    });
    expect(again.statusCode).toBe(409);
    expect(again.json().message).toBe("body/key The project already has a list with this key");
    // ADR-0094 п. 6, R-3: the same refusal for an admin in Russian.
    const russian = await h.app.inject({
      method: "POST",
      url: `${API}/projects/${P}/product-lists`,
      headers: { authorization: `Bearer ${tokens.projectAdmin}`, "accept-language": "ru" },
      payload: { key: "core", name: "Other", kind: "matrix" },
    });
    expect(russian.statusCode).toBe(409);
    expect(russian.json().message).toBe("body/key В проекте уже есть список с этим ключом");
    const bad = await call(tokens.projectAdmin, "POST", `/projects/${P}/product-lists`, {
      key: "Core List",
      name: "x",
      kind: "static",
    });
    expect(bad.statusCode).toBe(400);
  });

  test("static list: the file is the list; a new file replaces it (removed SKU deactivated)", async () => {
    const lists = await call(tokens.projectAdmin, "GET", `/projects/${P}/product-lists`);
    const core = lists.json().find((l: { key: string }) => l.key === "core");
    const url = `/projects/${P}/product-lists/${core.id}`;
    const first = await upload(
      `${url}/import`,
      csv(["product_code", "SKU-01", "SKU-02", "SKU-03", "NOPE", "SKU-01"]),
    );
    expect(first.json()).toEqual({
      accepted: 3,
      added: 3,
      removed: 0,
      errors: [
        {
          row: 5,
          column: "product_code",
          code: "unknown_product",
          message: "No SKU with this code",
        },
        {
          row: 6,
          column: "product_code",
          code: "duplicate_code",
          message: "The same code is already in row 2",
        },
      ],
    });
    const second = await upload(`${url}/import`, csv(["product_code", "SKU-02", "SKU-04"]));
    expect(second.json()).toMatchObject({ accepted: 2, added: 1, removed: 2 });

    const entries = await call(tokens.projectAdmin, "GET", `${url}/entries`);
    expect(entries.json().total).toBe(2);
    expect(
      entries
        .json()
        .entries.map((e: { product: ProductBody; outlet: unknown }) => [
          e.product.external_code,
          e.outlet,
        ]),
    ).toEqual([
      ["SKU-02", null],
      ["SKU-04", null],
    ]);
    const items = await query<{ code: string; active: boolean }>(
      h.db.ownerUrl,
      `SELECT p.external_code AS code, i.active FROM product_list_item i
       JOIN product p ON p.id = i.product_id WHERE i.list_id = $1 ORDER BY 1`,
      [core.id],
    );
    expect(items).toEqual([
      { code: "SKU-01", active: false },
      { code: "SKU-02", active: true },
      { code: "SKU-03", active: false },
      { code: "SKU-04", active: true },
    ]);
    // A static list is the same for every outlet: its active SKU.
    expect(await assortmentOf("Z", "core")).toEqual(["SKU-02", "SKU-04"]);
    const listed = await call(tokens.projectAdmin, "GET", `/projects/${P}/product-lists`);
    expect(listed.json().find((l: { key: string }) => l.key === "core").size).toBe(2);
  });

  test("an unknown list: 404", async () => {
    const missing = "0a000000-0000-4000-8000-0000000000ff";
    expect(
      (await call(tokens.projectAdmin, "GET", `/projects/${P}/product-lists/${missing}/entries`))
        .statusCode,
    ).toBe(404);
    expect(
      (
        await upload(
          `/projects/${P}/product-lists/${missing}/import`,
          csv(["product_code", "SKU-01"]),
        )
      ).statusCode,
    ).toBe(404);
  });
});

describe("S2-3, S2-I1: the matrix gives the assortment of an outlet", () => {
  let matrix = "";

  beforeAll(async () => {
    matrix = await createList("matrix", "matrix");
  });

  test("chain A × «super» → 1–40, chain A × any → 41–50, outlet X → 51; errors by row", async () => {
    const lines = ["chain,format,outlet_code,product_code,colour"];
    for (const code of range(1, 40)) lines.push(`A,super,,${code},`);
    for (const code of range(41, 50)) lines.push(`A,,,${code},`);
    lines.push(",,X,SKU-51,");
    lines.push("A,super,,NOPE,"); // row 53
    lines.push(",,NOWHERE,SKU-52,"); // row 54
    lines.push("A,,,SKU-52,red"); // row 55
    const res = await upload(`/projects/${P}/product-lists/${matrix}/import`, csv(lines));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ accepted: 51, removed: 0 });
    expect(
      res
        .json()
        .errors.map((e: { row: number; column: string; code: string }) => [
          e.row,
          e.column,
          e.code,
        ]),
    ).toEqual([
      [53, "product_code", "unknown_product"],
      [54, "outlet_code", "unknown_outlet"],
      [55, "colour", "unknown_attribute"],
    ]);
    // X: 40 + 10 + 1; Y (A, hyper): 10; Z (chain B): none.
    expect(res.json().added).toBe(51 + 10);

    expect(await assortmentOf("X", "matrix")).toEqual(range(1, 51));
    expect(await assortmentOf("Y", "matrix")).toEqual(range(41, 50));
    expect(await assortmentOf("Z", "matrix")).toEqual([]);

    const entries = await call(
      tokens.projectAdmin,
      "GET",
      `/projects/${P}/product-lists/${matrix}/entries?limit=2`,
    );
    expect(entries.json().total).toBe(51);
    expect(entries.json().entries[0]).toMatchObject({
      outlet: null,
      outlet_match: { chain: "A", format: "super" },
      product: { external_code: "SKU-01" },
    });
  });

  test("outlets change: the assortment follows; left pairs are deactivated, not deleted", async () => {
    const before = await assortmentRows(matrix);
    // Y becomes «super», Z joins chain A, X stays as it is.
    const res = await upload(
      `/projects/${P}/outlets/import`,
      csv(["external_code,name,chain,format", "Y,Outlet Y,A,super", "Z,Outlet Z,A,"]),
    );
    expect(res.json()).toMatchObject({ updated: 2, errors: [] });
    expect(await assortmentOf("Y", "matrix")).toEqual(range(1, 50));
    expect(await assortmentOf("Z", "matrix")).toEqual(range(41, 50));

    const after = await assortmentRows(matrix);
    const seqOf = (rows: typeof before, outlet: string, product: string) =>
      rows.find((r) => r.outlet === outlet && r.product === product)?.change_seq;
    // Rows of X did not move: devices do not get them again.
    expect(seqOf(after, "X", "SKU-01")).toBe(seqOf(before, "X", "SKU-01"));
    expect(seqOf(after, "Y", "SKU-41")).toBe(seqOf(before, "Y", "SKU-41"));

    // Y leaves chain A: its rows stay, deactivated, with a new change_seq.
    await upload(
      `/projects/${P}/outlets/import`,
      csv(["external_code,name,chain", "Y,Outlet Y,C"]),
    );
    expect(await assortmentOf("Y", "matrix")).toEqual([]);
    const gone = (await assortmentRows(matrix)).filter((r) => r.outlet === "Y");
    expect(gone).toHaveLength(50);
    expect(gone.every((r) => !r.active)).toBe(true);
    expect(Number(gone.find((r) => r.product === "SKU-41")?.change_seq)).toBeGreaterThan(
      Number(seqOf(after, "Y", "SKU-41")),
    );

    // Back to chain A «super»: the same rows are switched on again.
    await upload(
      `/projects/${P}/outlets/import`,
      csv(["external_code,name,chain", "Y,Outlet Y,A"]),
    );
    expect(await assortmentOf("Y", "matrix")).toEqual(range(1, 50));
    expect((await assortmentRows(matrix)).filter((r) => r.outlet === "Y")).toHaveLength(50);
  });

  test("a deactivated SKU or outlet leaves the assortment", async () => {
    await upload(
      `/projects/${P}/products/import`,
      csv(["external_code,name,active", "SKU-51,Product 51,false"]),
    );
    expect(await assortmentOf("X", "matrix")).toEqual(range(1, 50));
    await upload(
      `/projects/${P}/products/import`,
      csv(["external_code,name,active", "SKU-51,Product 51,true"]),
    );
    expect(await assortmentOf("X", "matrix")).toEqual(range(1, 51));

    await upload(
      `/projects/${P}/outlets/import`,
      csv(["external_code,name,active", "Z,Outlet Z,false"]),
    );
    const z = (await assortmentRows(matrix)).filter((r) => r.outlet === "Z");
    expect(z.length).toBeGreaterThan(0);
    expect(z.every((r) => !r.active)).toBe(true);
    // An inactive outlet has no assortment at all, static lists included (ADR-0030 п. 5).
    expect(await assortmentOf("Z", "core")).toEqual([]);
    await upload(
      `/projects/${P}/outlets/import`,
      csv(["external_code,name,active", "Z,Outlet Z,true"]),
    );
  });

  test("a new file replaces the rules of the list", async () => {
    const res = await upload(
      `/projects/${P}/product-lists/${matrix}/import`,
      csv(["Channel,product_code", "retail,SKU-52"]),
    );
    expect(res.json()).toMatchObject({ accepted: 1, errors: [] });
    for (const outlet of ["X", "Y", "Z"])
      expect(await assortmentOf(outlet, "matrix")).toEqual(["SKU-52"]);
    const rules = await query<{ n: number }>(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM product_list_rule WHERE list_id = $1",
      [matrix],
    );
    expect(rules[0]?.n).toBe(1);
  });

  test("a matrix file with neither product_code nor a static file of a matrix: 400", async () => {
    const res = await upload(`/projects/${P}/product-lists/${matrix}/import`, csv(["chain", "A"]));
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("Required columns are missing: product_code");
  });

  test("an outlet card; an unknown outlet: 404", async () => {
    const card = await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets/${outletIds.X}`);
    expect(card.statusCode).toBe(200);
    expect(card.json()).toMatchObject({
      external_code: "X",
      chain: "A",
      attributes: { format: "super" },
    });
    const missing = "0a000000-0000-4000-8000-0000000000ff";
    expect(
      (await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets/${missing}`)).statusCode,
    ).toBe(404);
    expect(
      (await call(tokens.projectAdmin, "GET", `/projects/${P}/outlets/${missing}/assortment`))
        .statusCode,
    ).toBe(404);
  });
});

describe("access", () => {
  const routes = (project: string) =>
    [
      ["GET", `/projects/${project}/products`],
      ["GET", `/projects/${project}/product-lists`],
      ["GET", `/projects/${project}/outlets/${outletIds.X}/assortment`],
      ["GET", `/projects/${project}/outlets/${outletIds.X}`],
    ] as const;

  const countRows = async () =>
    (
      await query<{ n: number }>(
        h.db.ownerUrl,
        `SELECT (SELECT count(*) FROM product) + (SELECT count(*) FROM product_list)
           + (SELECT count(*) FROM product_list_item) + (SELECT count(*) FROM product_list_rule)
           AS n`,
      )
    )[0]?.n;

  async function listOf(key: string): Promise<string> {
    const res = await call(tokens.projectAdmin, "GET", `/projects/${P}/product-lists`);
    return res.json().find((l: { key: string }) => l.key === key).id;
  }

  async function refusedEverywhere(as: string, project: string, status: number) {
    const core = await listOf("core");
    const before = await countRows();
    for (const [method, url] of routes(project)) {
      expect((await call(as, method, url)).statusCode, url).toBe(status);
    }
    const file = {
      format: "csv",
      content_base64: csv(["product_code", "SKU-01"]).toString("base64"),
    };
    const skuFile = {
      format: "csv",
      content_base64: csv(["external_code,name", "NEW-1,New"]).toString("base64"),
    };
    for (const [method, url, body] of [
      ["GET", `/projects/${project}/product-lists/${core}/entries`, undefined],
      ["POST", `/projects/${project}/product-lists/${core}/import`, file],
      ["POST", `/projects/${project}/products/import`, skuFile],
      ["POST", `/projects/${project}/product-lists`, { key: "x", name: "x", kind: "static" }],
    ] as const) {
      expect((await call(as, method, url, body)).statusCode, url).toBe(status);
    }
    expect(await countRows()).toBe(before);
  }

  test("observer and supervisor: 403 on every read and write, nothing written", async () => {
    await refusedEverywhere(tokens.observer, P, 403);
    await refusedEverywhere(tokens.supervisor, P, 403);
  });

  test("Project admin of another tenant: 404 on every read and write, nothing written", async () => {
    await refusedEverywhere(tokens.adminB, P, 404);
  });

  test("S2-11: the other project of the same tenant is invisible to its Project admin: 404", async () => {
    await refusedEverywhere(tokens.projectAdmin, IDS.otherProject, 404);
  });

  test("an id of another project inside one's own project: 404", async () => {
    const file = csv(["product_code", "SKU-01"]);
    expect(
      (await upload(`/projects/${P}/product-lists/${OTHER.list}/import`, file)).statusCode,
    ).toBe(404);
    expect(
      (await call(tokens.projectAdmin, "GET", `/projects/${P}/product-lists/${OTHER.list}/entries`))
        .statusCode,
    ).toBe(404);
    for (const url of [`/outlets/${OTHER.outlet}`, `/outlets/${OTHER.outlet}/assortment`]) {
      expect((await call(tokens.projectAdmin, "GET", `/projects/${P}${url}`)).statusCode).toBe(404);
    }
    // An unknown list is 404 before its file is read.
    const broken = await call(
      tokens.projectAdmin,
      "POST",
      `/projects/${P}/product-lists/${OTHER.list}/import`,
      {
        format: "xlsx",
        content_base64: Buffer.from("not a workbook").toString("base64"),
      },
    );
    expect(broken.statusCode).toBe(404);
  });

  test("Platform admin manages the SKU of any project", async () => {
    const res = await call(tokens.platformAdmin, "GET", `/projects/${B.project}/products`);
    expect(res.json().products.map((p: ProductBody) => p.external_code)).toEqual(["B-SKU"]);
  });

  test("no token: 401", async () => {
    const res = await h.app.inject({ method: "GET", url: `${API}/projects/${P}/products` });
    expect(res.statusCode).toBe(401);
  });
});

describe("S2-11, isolation: RLS alone hides other projects and tenants", () => {
  test("a bug in the access rules still reads nothing of tenant A from tenant B", async () => {
    const letEverythingThrough: CatalogAccess = {
      configure: (user) => {
        const tenantId = user.memberships[0]?.tenantId;
        return tenantId ? { tenantId } : undefined;
      },
    };
    const open = await harness(undefined, { seed: seedMore, catalogAccess: letEverythingThrough });
    try {
      const login = await open.app.inject({
        method: "POST",
        url: `${API}/auth/login`,
        payload: { email: B.admin.email, password: PASSWORD },
      });
      const res = await open.app.inject({
        method: "GET",
        url: `${API}/projects/${P}/products`,
        headers: { authorization: `Bearer ${login.json().access_token}` },
      });
      expect(res.statusCode).toBe(404);
    } finally {
      await open.close();
    }
  });

  test("under the context of another tenant or project SKU, lists and assortment are invisible", async () => {
    const appDb = createAppDatabase(h.db.appUrl);
    try {
      const repository = new ProductRepository(appDb);
      const page = { offset: 0, limit: 100 };
      const asB = { tenantId: B.tenant, projectId: P, userId: B.admin.id };
      expect((await repository.products(asB, page)).total).toBe(0);
      expect(await repository.lists(asB)).toEqual([]);
      expect(await repository.assortment(asB, outletIds.X ?? "")).toBeUndefined();
      const otherProject = {
        tenantId: IDS.tenant,
        projectId: IDS.otherProject,
        userId: USERS.projectAdmin.id,
      };
      expect(
        (await repository.products(otherProject, page)).rows.map((r) => r.externalCode),
      ).toEqual(["O-SKU"]);
      expect((await repository.lists(otherProject)).map((l) => l.key)).toEqual(["other"]);
      expect(await repository.assortment(otherProject, outletIds.X ?? "")).toBeUndefined();
      const [core] = await query<{ id: string }>(
        h.db.ownerUrl,
        "SELECT id FROM product_list WHERE project_id = $1 AND key = 'core'",
        [P],
      );
      const list = { id: core?.id ?? "", kind: "static" as const };
      expect(await repository.entries(otherProject, list, page)).toEqual({ total: 0, entries: [] });
      expect(await repository.entries(asB, list, page)).toEqual({ total: 0, entries: [] });
    } finally {
      await appDb.close();
    }
  });
});
