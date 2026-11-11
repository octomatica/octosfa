// Task O.4 against a migrated Postgres: directory files of field orders (scenario O-2, ADR-0130) —
// every directory, row errors, a repeated file, the full import of prices and stock, the lists of
// the admin, access rules and RLS between projects.
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;
const OTHER = IDS.otherProject;

const SKU = {
  one: "0d000000-0000-4000-8000-0000000000a1",
  two: "0d000000-0000-4000-8000-0000000000a2",
  three: "0d000000-0000-4000-8000-0000000000a3",
  other: "0d000000-0000-4000-8000-0000000000b1",
};
const OUTLET = {
  one: "0e000000-0000-4000-8000-0000000000a1",
  two: "0e000000-0000-4000-8000-0000000000a2",
  other: "0e000000-0000-4000-8000-0000000000b1",
};
const OTHER_PRICE_LIST = "0f000000-0000-4000-8000-0000000000b1";

let h: Harness;
const tokens = { platformAdmin: "", projectAdmin: "", observer: "", supervisor: "" };

async function token(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, {
    seed: async (db) => {
      await query(
        db.ownerUrl,
        `INSERT INTO product (id, tenant_id, project_id, external_code, name) VALUES
           ($1, $5, $6, 'SKU-1', 'Juice'), ($2, $5, $6, 'SKU-2', 'Water'),
           ($3, $5, $6, 'SKU-3', 'Tea'), ($4, $5, $7, 'SKU-OTHER', 'Other')`,
        [SKU.one, SKU.two, SKU.three, SKU.other, IDS.tenant, P, OTHER],
      );
      await query(
        db.ownerUrl,
        `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone) VALUES
           ($1, $4, $5, 'O-1', 'Shop one', 'Europe/Warsaw'),
           ($2, $4, $5, 'O-2', 'Shop two', 'Europe/Warsaw'),
           ($3, $4, $6, 'O-OTHER', 'Other shop', 'Europe/Warsaw')`,
        [OUTLET.one, OUTLET.two, OUTLET.other, IDS.tenant, P, OTHER],
      );
      await query(
        db.ownerUrl,
        `INSERT INTO price_list (id, tenant_id, project_id, external_code, name)
         VALUES ($1, $2, $3, 'PL-1', 'Other base')`,
        [OTHER_PRICE_LIST, IDS.tenant, OTHER],
      );
      await query(
        db.ownerUrl,
        `INSERT INTO product_price (tenant_id, project_id, price_list_id, product_id, price)
         VALUES ($1, $2, $3, $4, 1)`,
        [IDS.tenant, OTHER, OTHER_PRICE_LIST, SKU.other],
      );
    },
  });
  tokens.platformAdmin = await token(USERS.platformAdmin.email);
  tokens.projectAdmin = await token(USERS.projectAdmin.email);
  tokens.observer = await token(USERS.observer.email);
  tokens.supervisor = await token(USERS.supervisor.email);
});
afterAll(() => h.close());

function call(method: "GET" | "POST", url: string, payload?: object, as = tokens.projectAdmin) {
  return h.app.inject({
    method,
    url: `${API}${url}`,
    headers: { authorization: `Bearer ${as}` },
    ...(payload ? { payload } : {}),
  });
}

const csv = (lines: string[]) => Buffer.from(`${lines.join("\n")}\n`).toString("base64");

async function importCsv(directory: string, lines: string[], as?: string, project = P) {
  return call(
    "POST",
    `/projects/${project}/order-directories/${directory}/import`,
    { format: "csv", content_base64: csv(lines) },
    as,
  );
}

/** Imports and expects 200; resolves with the summary. */
async function load(directory: string, lines: string[]) {
  const res = await importCsv(directory, lines);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as {
    created: number;
    updated: number;
    unchanged: number;
    deactivated: number;
    errors: { row: number; column?: string; code: string }[];
  };
}

const list = async (url: string) => {
  const res = await call("GET", `/projects/${P}/order-directories/${url}`);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};

const maxSeq = async (table: string) =>
  Number(
    (
      await query<{ s: string | null }>(
        h.db.ownerUrl,
        `SELECT max(change_seq)::text AS s FROM ${table} WHERE project_id = $1`,
        [P],
      )
    )[0]?.s ?? 0,
  );

describe("access", () => {
  test("observer and supervisor — 403, a project the admin does not see — 404", async () => {
    const lines = ["external_code,name", "PL-1,Base"];
    expect((await importCsv("price-lists", lines, tokens.observer)).statusCode).toBe(403);
    expect((await importCsv("price-lists", lines, tokens.supervisor)).statusCode).toBe(403);
    expect((await importCsv("price-lists", lines, undefined, OTHER)).statusCode).toBe(404);
    const res = await call(
      "GET",
      `/projects/${P}/order-directories/price-lists`,
      undefined,
      tokens.observer,
    );
    expect(res.statusCode).toBe(403);
    expect((await call("GET", `/projects/${OTHER}/order-directories/promos`)).statusCode).toBe(404);
  });

  test("an unknown directory and a file without a required column — 400", async () => {
    expect((await importCsv("orders", ["external_code,name", "X,Y"])).statusCode).toBe(400);
    const res = await importCsv("prices", ["price_list_code,product_code", "PL-1,SKU-1"]);
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toContain("price");
  });
});

describe("entities", () => {
  test("price lists: created, a repeated file writes nothing, a changed name is an update", async () => {
    expect(await load("price-lists", ["external_code,name", "PL-1,Base", "PL-2,Promo"])).toEqual({
      created: 2,
      updated: 0,
      unchanged: 0,
      deactivated: 0,
      errors: [],
    });
    const seq = await maxSeq("price_list");
    const again = await load("price-lists", ["External Code;Name", "PL-1;Base", "PL-2;Promo"]);
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
    expect(await maxSeq("price_list")).toBe(seq);
    const renamed = await load("price-lists", ["external_code,name,active", "PL-2,Promo 2,"]);
    expect(renamed).toMatchObject({ created: 0, updated: 1, unchanged: 0 });
    const rows = await list("price-lists");
    expect(
      rows.map((r: { external_code: string; name: string }) => [r.external_code, r.name]),
    ).toEqual([
      ["PL-1", "Base"],
      ["PL-2", "Promo 2"],
    ]);
    // The other project's PL-1 is another row.
    const [other] = await query<{ name: string }>(
      h.db.ownerUrl,
      "SELECT name FROM price_list WHERE id = $1",
      [OTHER_PRICE_LIST],
    );
    expect(other?.name).toBe("Other base");
  });

  test("warehouses and counterparties; deactivation by the column active", async () => {
    await load("warehouses", ["external_code,name", "W-1,Main", "W-2,North"]);
    const off = await load("warehouses", ["external_code,name,active", "W-2,North,нет"]);
    expect(off).toMatchObject({ updated: 1 });
    expect(
      (await list("warehouses?active=true")).map((w: { external_code: string }) => w.external_code),
    ).toEqual(["W-1"]);
    const bad = await load("counterparties", [
      "external_code,name,active",
      "C-1,Shop LLC,yes",
      ",No code,",
      "C-2,,",
      "C-3,Third,maybe",
      "C-1,Again,",
    ]);
    expect(bad.created).toBe(1);
    expect(bad.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [3, "external_code", "required"],
      [4, "name", "required"],
      [5, "active", "invalid_active"],
      [6, "external_code", "duplicate_code"],
    ]);
  });
});

describe("prices and stock: full by price list or warehouse", () => {
  test("prices: row errors, a repeated file, a missing SKU deactivated, a pair in error kept", async () => {
    const first = await load("prices", [
      "price_list_code,product_code,price",
      'PL-1,SKU-1,"10,50"',
      "PL-1,SKU-2,5",
      "PL-1,SKU-OTHER,3",
      "PL-1,SKU-3,-1",
      "PL-9,SKU-1,1",
      "PL-2,SKU-1,7.12345",
    ]);
    expect(first).toMatchObject({ created: 2, updated: 0, unchanged: 0, deactivated: 0 });
    expect(first.errors.map((e) => [e.row, e.code])).toEqual([
      [4, "unknown_product"],
      [5, "invalid_number"],
      [6, "unknown_price_list"],
      [7, "invalid_number"],
    ]);
    const again = await load("prices", [
      "price_list_code,product_code,price",
      "PL-1,SKU-1,10.5",
      "PL-1,SKU-2,5.0000",
    ]);
    expect(again).toMatchObject({ created: 0, updated: 0, unchanged: 2, deactivated: 0 });

    const page = await list(`price-lists`);
    const pl1 = page.find((p: { external_code: string }) => p.external_code === "PL-1");
    expect(pl1.prices).toBe(2);
    const prices = await list(`price-lists/${pl1.id}/prices`);
    expect(
      prices.rows.map((r: { product: { external_code: string }; price: string }) => [
        r.product.external_code,
        r.price,
      ]),
    ).toEqual([
      ["SKU-1", "10.5"],
      ["SKU-2", "5"],
    ]);

    // SKU-2 is missing: deactivated; SKU-1 in error keeps its price.
    const partial = await load("prices", [
      "price_list_code,product_code,price",
      "PL-1,SKU-1,abc",
      "PL-1,SKU-3,2",
    ]);
    expect(partial).toMatchObject({ created: 1, deactivated: 1 });
    const after = await list(`price-lists/${pl1.id}/prices?active=true`);
    expect(
      after.rows.map((r: { product: { external_code: string }; price: string }) => [
        r.product.external_code,
        r.price,
      ]),
    ).toEqual([
      ["SKU-1", "10.5"],
      ["SKU-3", "2"],
    ]);
    // A price list not in the file keeps its prices; the other project is untouched.
    const [other] = await query<{ active: boolean }>(
      h.db.ownerUrl,
      "SELECT active FROM product_price WHERE price_list_id = $1",
      [OTHER_PRICE_LIST],
    );
    expect(other?.active).toBe(true);

    // A price list only in rows with errors keeps all its prices.
    await load("prices", ["price_list_code,product_code,price", "PL-2,SKU-1,4", "PL-2,SKU-2,4"]);
    const typo = await load("prices", [
      "price_list_code,product_code,price",
      "PL-1,SKU-1,10.5",
      "PL-1,SKU-3,2",
      "PL-2,SKU-3,x",
    ]);
    expect(typo).toMatchObject({ unchanged: 2, deactivated: 0 });
    expect(typo.errors.map((e) => e.code)).toEqual(["invalid_number"]);

    // The price comes back with the SKU.
    const back = await load("prices", [
      "price_list_code,product_code,price",
      "PL-1,SKU-1,10.5",
      "PL-1,SKU-2,6",
      "PL-1,SKU-3,2",
    ]);
    expect(back).toMatchObject({ created: 0, updated: 1, unchanged: 2, deactivated: 0 });
  });

  test("stock from XLSX; a file of W-1 without SKU-2 deactivates it, W-2 is kept (O-2)", async () => {
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("Stock");
    sheet.addRow(["warehouse_code", "product_code", "quantity"]);
    sheet.addRow(["W-1", "SKU-1", 12]);
    sheet.addRow(["W-1", "SKU-2", 3]);
    sheet.addRow(["W-2", "SKU-2", 0]);
    sheet.addRow(["W-1", "SKU-3", 1.5]);
    const content = Buffer.from(await book.xlsx.writeBuffer()).toString("base64");
    const res = await call("POST", `/projects/${P}/order-directories/stock/import`, {
      format: "xlsx",
      content_base64: content,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ created: 3, deactivated: 0 });
    expect(res.json().errors).toEqual([
      expect.objectContaining({ row: 5, column: "quantity", code: "invalid_number" }),
    ]);

    const before = await maxSeq("stock");
    const w1 = await load("stock", ["warehouse_code,product_code,quantity", "W-1,SKU-1,12"]);
    expect(w1).toMatchObject({ unchanged: 1, deactivated: 1 });
    expect(await maxSeq("stock")).toBeGreaterThan(before);
    const rows = await query<{ code: string; quantity: number; active: boolean }>(
      h.db.ownerUrl,
      `SELECT w.external_code || '/' || p.external_code AS code, s.quantity, s.active
       FROM stock s JOIN warehouse w ON w.id = s.warehouse_id JOIN product p ON p.id = s.product_id
       ORDER BY 1`,
    );
    expect(rows).toEqual([
      { code: "W-1/SKU-1", quantity: 12, active: true },
      { code: "W-1/SKU-2", quantity: 3, active: false },
      { code: "W-2/SKU-2", quantity: 0, active: true },
    ]);
    const warehouses = await list("warehouses");
    const id = warehouses.find((w: { external_code: string }) => w.external_code === "W-1").id;
    const stock = await list(`warehouses/${id}/stock?search=juice`);
    expect(stock).toMatchObject({
      total: 1,
      rows: [{ product: { external_code: "SKU-1" }, quantity: 12 }],
    });
  });
});

describe("groups", () => {
  test("a parent later in the file, an unknown parent, a cycle; the tree and its members", async () => {
    const res = await load("product-groups", [
      "external_code,name,parent_code,sort_index",
      "G-JUICE,Juices,G-DRINKS,2",
      "G-DRINKS,Drinks,,1",
      "G-X,Lost,G-NONE,",
      "G-SELF,Self,G-SELF,",
      "G-WATER,Water,G-DRINKS,x",
    ]);
    expect(res).toMatchObject({ created: 2, updated: 0 });
    expect(res.errors.map((e) => [e.row, e.code])).toEqual([
      [4, "unknown_group"],
      [5, "group_cycle"],
      [6, "invalid_number"],
    ]);
    // Drinks under Juices would close a cycle; renaming without the parent column keeps the tree.
    const cycle = await load("product-groups", [
      "external_code,name,parent_code",
      "G-DRINKS,Drinks,G-JUICE",
    ]);
    expect(cycle.errors.map((e) => e.code)).toEqual(["group_cycle"]);
    expect(
      await load("product-groups", ["external_code,name", "G-JUICE,Juice drinks"]),
    ).toMatchObject({ updated: 1 });
    const moved = await load("product-groups", [
      "external_code,name,parent_code",
      "G-JUICE,Juice drinks,",
    ]);
    expect(moved).toMatchObject({ updated: 1, unchanged: 0 });
    await load("product-groups", [
      "external_code,name,parent_code",
      "G-JUICE,Juice drinks,G-DRINKS",
    ]);

    // Only the row that changes a parent is refused; a row repeating its parent is written.
    await load("product-groups", [
      "external_code,name,parent_code",
      "G-T,T,",
      "G-S,S,G-T",
      "G-R,R,G-S",
    ]);
    const closing = await load("product-groups", [
      "external_code,name,parent_code",
      "G-T,T,G-R",
      "G-S,S renamed,G-T",
    ]);
    expect(closing).toMatchObject({ updated: 1 });
    expect(closing.errors.map((e) => [e.row, e.code])).toEqual([[2, "group_cycle"]]);
    // Two new groups in a cycle are both refused, and then a child of one has no parent.
    const loop = await load("product-groups", [
      "external_code,name,parent_code",
      "G-A,A,G-B",
      "G-B,B,G-A",
      "G-C,C,G-A",
    ]);
    expect(loop).toMatchObject({ created: 0 });
    expect(loop.errors.map((e) => [e.row, e.code])).toEqual([
      [2, "group_cycle"],
      [3, "group_cycle"],
      [4, "unknown_group"],
    ]);
    await load("product-groups", [
      "external_code,name,active",
      "G-T,T,false",
      "G-S,S,false",
      "G-R,R,false",
    ]);

    const members = await load("product-group-members", [
      "group_code,product_code,active",
      "G-JUICE,SKU-1,",
      "G-DRINKS,SKU-1,",
      "G-DRINKS,SKU-2,",
      "G-NONE,SKU-2,",
      "G-DRINKS,SKU-9,",
    ]);
    expect(members).toMatchObject({ created: 3 });
    expect(members.errors.map((e) => e.code)).toEqual(["unknown_group", "unknown_product"]);
    await load("product-group-members", ["group_code,product_code,active", "G-DRINKS,SKU-2,false"]);

    const tree = await list("product-groups?active=true");
    expect(
      tree.map((g: { external_code: string; parent_id: string | null; products: number }) => [
        g.external_code,
        g.products,
      ]),
    ).toEqual([
      ["G-DRINKS", 1],
      ["G-JUICE", 1],
    ]);
    const drinks = tree[0];
    expect(tree[1].parent_id).toBe(drinks.id);
    const page = await list(`product-groups/${drinks.id}/products`);
    expect(page.rows).toEqual([
      { product: { id: SKU.one, external_code: "SKU-1", name: "Juice" }, active: true },
      { product: { id: SKU.two, external_code: "SKU-2", name: "Water" }, active: false },
    ]);
    const missing = await call(
      "GET",
      `/projects/${P}/order-directories/product-groups/${SKU.one}/products`,
    );
    expect(missing.statusCode).toBe(404);
  });
});

describe("contracts and outlet data", () => {
  test("contracts: references, a kept warehouse, the outlet never changes", async () => {
    await load("counterparties", ["external_code,name", "C-9,Ninth"]);
    const res = await load("contracts", [
      "external_code,name,outlet_code,counterparty_code,price_list_code,warehouse_code",
      "K-1,Main,O-1,C-1,PL-1,W-1",
      "K-2,Second,O-1,C-1,PL-2,",
      "K-3,Bad,O-OTHER,C-1,PL-1,",
      "K-4,Bad,O-1,C-NONE,PL-1,",
      "K-5,Bad,O-1,C-1,PL-1,W-NONE",
    ]);
    expect(res).toMatchObject({ created: 2 });
    expect(res.errors.map((e) => [e.row, e.code])).toEqual([
      [4, "unknown_outlet"],
      [5, "unknown_counterparty"],
      [6, "unknown_warehouse"],
    ]);
    const renamed = await load("contracts", [
      "external_code,name,outlet_code,counterparty_code,price_list_code",
      "K-1,Main 2,O-1,C-9,PL-1",
      "K-2,Second,O-2,C-1,PL-2",
    ]);
    expect(renamed).toMatchObject({ updated: 1 });
    expect(renamed.errors.map((e) => [e.row, e.code])).toEqual([[3, "outlet_changed"]]);

    const page = await list(`contracts?outlet_id=${OUTLET.one}`);
    expect(page.total).toBe(2);
    expect(page.contracts[0]).toMatchObject({
      external_code: "K-1",
      name: "Main 2",
      outlet: { external_code: "O-1", name: "Shop one" },
      counterparty: { external_code: "C-9" },
      price_list: { external_code: "PL-1" },
      warehouse: { external_code: "W-1" },
      price_rules: 0,
    });
    expect(page.contracts[1].warehouse).toBeNull();
    const parties = await list("counterparties?search=c-9");
    expect(parties.counterparties).toEqual([
      expect.objectContaining({ external_code: "C-9", contracts: 1 }),
    ]);
  });

  test("individual prices of a contract: a SKU or a group", async () => {
    const res = await load("contract-price-rules", [
      "contract_code,product_code,group_code,price_list_code",
      "K-1,SKU-1,,PL-2",
      "K-1,,G-DRINKS,PL-2",
      "K-1,SKU-2,G-DRINKS,PL-2",
      "K-1,,,PL-2",
      "K-NONE,SKU-1,,PL-2",
    ]);
    expect(res).toMatchObject({ created: 2 });
    expect(res.errors.map((e) => [e.row, e.code])).toEqual([
      [4, "product_or_group"],
      [5, "product_or_group"],
      [6, "unknown_contract"],
    ]);
    const again = await load("contract-price-rules", [
      "contract_code,product_code,group_code,price_list_code",
      "K-1,SKU-1,,PL-1",
      "K-1,,G-DRINKS,PL-2",
    ]);
    expect(again).toMatchObject({ updated: 1, unchanged: 1 });
    const page = await list("contracts?search=K-1");
    const rules = await list(`contracts/${page.contracts[0].id}/price-rules`);
    expect(rules).toEqual([
      expect.objectContaining({
        product: expect.objectContaining({ external_code: "SKU-1" }),
        group: null,
        price_list: expect.objectContaining({ external_code: "PL-1" }),
      }),
      expect.objectContaining({
        product: null,
        group: expect.objectContaining({ external_code: "G-DRINKS" }),
      }),
    ]);
  });

  test("promos, their outlets and days off", async () => {
    const res = await load("promos", [
      "external_code,name,starts_on,ends_on",
      "PR-1,Summer,01.06.2026,2026-08-31",
      "PR-2,Wrong,2026-09-10,2026-09-01",
      "PR-3,Wrong,2026-02-30,2026-03-01",
    ]);
    expect(res).toMatchObject({ created: 1 });
    expect(res.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [3, "ends_on", "invalid_dates"],
      [4, "starts_on", "invalid_date"],
    ]);
    const outlets = await load("promo-outlets", [
      "promo_code,outlet_code",
      "PR-1,O-1",
      "PR-1,O-2",
      "PR-9,O-1",
    ]);
    expect(outlets).toMatchObject({ created: 2 });
    expect(outlets.errors.map((e) => e.code)).toEqual(["unknown_promo"]);
    const promos = await list("promos");
    expect(promos.promos).toEqual([
      expect.objectContaining({
        external_code: "PR-1",
        starts_on: "2026-06-01",
        ends_on: "2026-08-31",
        outlets: 2,
      }),
    ]);
    const page = await list(`promos/${promos.promos[0].id}/outlets?limit=1&offset=1`);
    expect(page).toEqual({
      total: 2,
      rows: [{ outlet: { id: OUTLET.two, external_code: "O-2", name: "Shop two" }, active: true }],
    });

    const days = await load("closed-days", [
      "outlet_code,date,active",
      "O-1,2026-12-25,",
      "O-1,31.12.2026,",
      "O-2,2026-12-25,",
      "O-1,2026-12-25,",
    ]);
    expect(days).toMatchObject({ created: 3 });
    expect(days.errors.map((e) => e.code)).toEqual(["duplicate_code"]);
    await load("closed-days", ["outlet_code,date,active", "O-1,2026-12-25,false"]);
    const closed = await list(`closed-days?outlet_id=${OUTLET.one}&active=true`);
    expect(closed.days.map((d: { date: string }) => d.date)).toEqual(["2026-12-31"]);
  });

  test("the same codes in the other project are other rows (codes resolve only in the project, see SKU-OTHER and O-OTHER above)", async () => {
    const res = await call(
      "POST",
      `/projects/${OTHER}/order-directories/price-lists/import`,
      { format: "csv", content_base64: csv(["external_code,name", "PL-2,Other promo"]) },
      tokens.platformAdmin,
    );
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ created: 1, errors: [] });
    const rows = await query<{ project_id: string; name: string }>(
      h.db.ownerUrl,
      "SELECT project_id, name FROM price_list WHERE external_code = 'PL-2' ORDER BY name",
    );
    expect(rows).toEqual([
      { project_id: OTHER, name: "Other promo" },
      { project_id: P, name: "Promo 2" },
    ]);
  });
});
