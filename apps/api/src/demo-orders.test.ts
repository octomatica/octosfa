// The demo orders (task O.17, ADR-0142) against a migrated Postgres: the files of demo/orders/ are
// what `demoOrderFiles` builds from demo/outlets.csv and demo/products.csv; the command imports
// them over the demo outlets and SKU without one refused row, turns orders on with the demo
// settings and gives the field worker named «Может создавать заказы»; a rerun changes nothing; the
// phone of the field worker pulls the directories of its outlet and the server accepts an order
// made of them by the prices of the files (O-1, O-2, O-6 on the demo set).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolvePriceList } from "@sfa/config";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { mobileToken } from "../test/visits-fixture.ts";
import { SURFACES } from "./app.ts";
import {
  csvText,
  DEMO_ORDER_FILES,
  DEMO_ORDER_SETTINGS,
  type DemoProduct,
  demoOrderFiles,
  weightOf,
} from "./demo-order-files.ts";
import { type DemoOrderDeps, DemoOrderError, seedDemoOrders } from "./demo-orders.ts";

const ADMIN = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const T = IDS.tenant;
const demo = (file: string) =>
  readFileSync(resolve(import.meta.dirname, "../../../demo", file), "utf8");

/** Rows of a demo CSV without the BOM, the header first; the demo files quote no cell. */
const rowsOf = (file: string) =>
  demo(file)
    .replace(/^﻿/, "")
    .split("\r\n")
    .filter((l) => l !== "")
    .map((l) => l.split(","));

function records(file: string): Record<string, string>[] {
  const [header = [], ...rows] = rowsOf(file);
  return rows.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])));
}

const OUTLETS = records("outlets.csv").map((r) => ({
  external_code: r.external_code ?? "",
  name: r.name ?? "",
  city: r.city ?? null,
  chain: r.chain === "" ? null : (r.chain ?? null),
}));
const PRODUCTS: DemoProduct[] = records("products.csv").map((r) => ({
  external_code: r.external_code ?? "",
  name: r.name ?? "",
  brand: r.brand ?? null,
  category: r.category ?? null,
  volume: r.volume ?? null,
  rrp: r.rrp ?? null,
}));

let h: Harness;
let pa = "";
let deps: DemoOrderDeps;
const OPTIONS = {
  projectId: P,
  adminEmail: USERS.projectAdmin.email,
  workers: [USERS.fieldWorker.email],
};

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

async function importAs(token: string, path: string, file: string) {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/projects/${P}${path}`,
    headers: { authorization: `Bearer ${token}` },
    payload: { format: "csv", content_base64: Buffer.from(demo(file)).toString("base64") },
  });
  expect(res.statusCode).toBe(200);
  expect(res.json().errors).toEqual([]);
}

const owner = <R>(text: string, params: unknown[] = []) =>
  query(h.db.ownerUrl, text, params) as Promise<R[]>;

beforeAll(async () => {
  // Thursday 2026-11-12, 09:00 in Warsaw: the promos of the files are on, no holiday near.
  h = await harness(undefined, { start: new Date("2026-11-12T08:00:00Z") });
  pa = await adminToken(USERS.projectAdmin.email);
  await importAs(pa, "/outlets/import", "outlets.csv");
  await importAs(pa, "/products/import", "products.csv");
  // A published configuration with a currency: an order takes it (ADR-0128 п. 3).
  await owner(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, jsonb_build_object('currency', 'PLN'), $3)`,
    [T, P, USERS.projectAdmin.id],
  );
  await owner(
    `UPDATE project SET current_config_version_id =
       (SELECT id FROM config_version WHERE project_id = $1 AND version = 1) WHERE id = $1`,
    [P],
  );
  deps = { app: h.app, token: adminToken, log: () => {} };
}, 180_000);

afterAll(async () => {
  await h?.close();
});

describe("demo order files", () => {
  test("demo/orders/ holds what the outlets and SKU of the demo set give", () => {
    const files = demoOrderFiles(OUTLETS, PRODUCTS);
    for (const [file] of DEMO_ORDER_FILES) {
      expect(demo(`orders/${file}`), file).toBe(csvText(files[file]));
    }
    // The same set in another order gives the same files.
    expect(demoOrderFiles([...OUTLETS].reverse(), [...PRODUCTS].reverse())).toEqual(files);
  });

  test("they cover every outlet and SKU: a contract each, a base and a key price each", () => {
    const files = demoOrderFiles(OUTLETS, PRODUCTS);
    const contracted = new Set(files["contracts.csv"].slice(1).map((r) => r[2]));
    expect(contracted.size).toBe(OUTLETS.length);
    const prices = files["prices.csv"].slice(1);
    for (const list of ["PL-BASE", "PL-KEY"]) {
      expect(prices.filter((r) => r[0] === list)).toHaveLength(PRODUCTS.length);
    }
    for (const [, , price] of prices) expect(Number(price)).toBeGreaterThan(0);
    // The groups are a tree of categories and brands; every SKU is in exactly one brand group.
    const codes = files["product-groups.csv"].slice(1).map((r) => r[0]);
    expect(new Set(codes).size).toBe(codes.length);
    const members = files["product-group-members.csv"].slice(1);
    const brandGroups = new Set(
      codes.filter((c) => files["product-groups.csv"].some((g) => g[0] === c && g[2] !== "")),
    );
    expect(members.filter((m) => brandGroups.has(m[0]))).toHaveLength(PRODUCTS.length);
    // A contract rule matches only direct groups (spec §8): every group of a rule has direct SKU.
    const direct = new Set(members.map((m) => m[0]));
    const ruled = new Set(files["contract-price-rules.csv"].slice(1).map((r) => r[1]));
    expect(ruled.size).toBeGreaterThan(0);
    for (const group of ruled) expect(direct.has(group), group).toBe(true);
  });

  test("the rules of the contracts resolve on the phone: coffee and Fizzo by the promo list", () => {
    const files = demoOrderFiles(OUTLETS, PRODUCTS);
    const groupsOf = (sku: string) =>
      files["product-group-members.csv"].filter((m) => m[1] === sku).map((m) => m[0] ?? "");
    const rulesOf = (contract: string) =>
      files["contract-price-rules.csv"]
        .filter((r) => r[0] === contract)
        .map((r) => ({ group: r[1] ?? "", priceList: r[2] ?? "" }));
    const pricedIn = (sku: string) =>
      files["prices.csv"].filter((r) => r[1] === sku).map((r) => r[0] ?? "");
    const resolve = (contract: string, sku: string, base: string) =>
      resolvePriceList({
        product: sku,
        groups: groupsOf(sku),
        base,
        rules: rulesOf(contract),
        pricedIn: pricedIn(sku),
      });
    // DEMO-0195: Grand Basket in Rumia — both rules; milk stays on the key accounts' list.
    expect(resolve("K-DEMO-0195", "SKU-0113", "PL-KEY")).toBe("PL-PROMO");
    expect(resolve("K-DEMO-0195", "SKU-0001", "PL-KEY")).toBe("PL-PROMO");
    expect(resolve("K-DEMO-0195", "SKU-0062", "PL-KEY")).toBe("PL-KEY");
    // Every coffee and tea SKU of every Grand Basket supply contract.
    const coffee = PRODUCTS.filter((p) => p.category === "Coffee & Tea");
    const contracts = new Set(
      files["contract-price-rules.csv"]
        .slice(1)
        .filter((r) => r[1] === "G-COFFEE-TEA")
        .map((r) => r[0] ?? ""),
    );
    expect(contracts.size).toBeGreaterThan(0);
    for (const contract of contracts) {
      for (const p of coffee) expect(resolve(contract, p.external_code, "PL-KEY")).toBe("PL-PROMO");
    }
  });

  test("the weight comes from the size; an unknown size weighs nothing", () => {
    expect(weightOf("0.5 l")).toBe("0.525");
    expect(weightOf("200 g")).toBe("0.220");
    expect(weightOf("20 bags")).toBe("0.050");
    expect([weightOf("a box"), weightOf(null), weightOf("x l")]).toEqual([
      "0.000",
      "0.000",
      "0.000",
    ]);
  });

  test("without the recommended price the base price is 5.00", () => {
    const files = demoOrderFiles(OUTLETS.slice(0, 1), [
      { ...PRODUCTS[0], rrp: null } as DemoProduct,
    ]);
    expect(files["prices.csv"][1]).toEqual(["PL-BASE", "SKU-0001", "5.00"]);
  });
});

/** An API that answers the calls of the command from [answers] by path; records the calls. */
function fakeApp(answers: (method: string, path: string) => unknown) {
  const calls: string[] = [];
  const app = {
    async inject(req: { method: string; url: string }) {
      const path = req.url.replace(`${ADMIN}/projects/${P}`, "");
      calls.push(`${req.method} ${path}`);
      const body = answers(req.method, path);
      return { statusCode: 200, json: () => body };
    },
  } as unknown as DemoOrderDeps["app"];
  return { app, calls };
}

const FAKE_WORKER = {
  id: USERS.fieldWorker.id,
  email: USERS.fieldWorker.email,
  role: "field_worker",
  can_order: false,
  deactivated_at: null,
};

describe("seed-demo-orders refusals", () => {
  test("a project without outlets or SKU: load the demo files first, nothing is written", async () => {
    const { app, calls } = fakeApp((_, path) => {
      if (path.startsWith("/users")) return [FAKE_WORKER];
      if (path.startsWith("/outlets")) return { total: 0, outlets: [] };
      if (path.startsWith("/products")) return { total: 0, products: [] };
      return {};
    });
    await expect(
      seedDemoOrders({ app, token: async () => "t", log: () => {} }, OPTIONS),
    ).rejects.toThrow("load demo/outlets.csv and demo/products.csv first");
    expect(calls.filter((c) => !c.startsWith("GET"))).toEqual([]);
  });

  test("a refused row stops the command with its row; orders stay off", async () => {
    const { app, calls } = fakeApp((method, path) => {
      if (path.startsWith("/users")) return [FAKE_WORKER];
      if (path.startsWith("/outlets")) return { total: 1, outlets: OUTLETS.slice(0, 1) };
      if (method === "GET" && path.startsWith("/products")) {
        return { total: 1, products: [{ ...PRODUCTS[0], attributes: {} }] };
      }
      if (method === "POST" && path === "/order-directories/prices/import") {
        return {
          created: 0,
          updated: 0,
          errors: [{ row: 3, column: "price", code: "invalid_number", message: "x" }],
        };
      }
      return { created: 1, updated: 0, unchanged: 0, deactivated: 0, errors: [] };
    });
    const run = seedDemoOrders({ app, token: async () => "t", log: () => {} }, OPTIONS);
    await expect(run).rejects.toBeInstanceOf(DemoOrderError);
    await expect(run).rejects.toThrow("prices.csv: 1 rows refused (row 3 price invalid_number)");
    expect(calls).not.toContain("PATCH /order-settings");
    expect(calls.some((c) => c.startsWith("PATCH /users"))).toBe(false);
  });
});

describe("seed-demo-orders", () => {
  test("refuses a role without the right and a worker who is not a field worker", async () => {
    await expect(
      seedDemoOrders(deps, { ...OPTIONS, adminEmail: USERS.observer.email }),
    ).rejects.toBeInstanceOf(DemoOrderError);
    await expect(
      seedDemoOrders(deps, { ...OPTIONS, workers: [USERS.supervisor.email] }),
    ).rejects.toThrow(`${USERS.supervisor.email} is not an active field worker of this project`);
    const [row] = await owner<{ orders_enabled: boolean; n: number }>(
      `SELECT orders_enabled, (SELECT count(*)::int FROM contract WHERE project_id = $1) AS n
         FROM project WHERE id = $1`,
      [P],
    );
    expect(row).toEqual({ orders_enabled: false, n: 0 });
  });

  test("imports every file without a refused row, turns orders on and gives the flag", async () => {
    const summary = await seedDemoOrders(deps, OPTIONS);
    expect(summary).toMatchObject({
      outlets: 300,
      products: 150,
      granted: [USERS.fieldWorker.email],
      settings: DEMO_ORDER_SETTINGS,
    });
    const files = demoOrderFiles(OUTLETS, PRODUCTS);
    for (const line of summary.imports) {
      const rows = files[line.file].length - 1;
      // SKU are there already: the file adds weight and VAT to each.
      if (line.file === "products-order-data.csv") expect(line.updated, line.file).toBe(rows);
      else expect(line.created, line.file).toBe(rows);
      expect(line.deactivated, line.file).toBe(0);
    }
    const [project] = await owner(
      `SELECT orders_enabled, order_vat_rate::text AS vat, order_discount_edit AS discount,
              order_promo_enabled AS promo
         FROM project WHERE id = $1`,
      [P],
    );
    expect(project).toEqual({ orders_enabled: true, vat: "23.00", discount: true, promo: true });
    const flags = await owner<{ email: string; can_order: boolean }>(
      `SELECT u.email, m.can_order FROM project_membership m JOIN "user" u ON u.id = m.user_id
        WHERE m.project_id = $1 AND m.role = 'field_worker' ORDER BY u.email`,
      [P],
    );
    expect(flags).toContainEqual({ email: USERS.fieldWorker.email, can_order: true });
  });

  test("a rerun changes nothing: every file unchanged, no flag given", async () => {
    const seqBefore = await owner<{ n: string }>(
      "SELECT max(change_seq)::text AS n FROM contract WHERE project_id = $1",
      [P],
    );
    const summary = await seedDemoOrders(deps, OPTIONS);
    expect(summary.granted).toEqual([]);
    for (const line of summary.imports) {
      expect(line, line.file).toMatchObject({ created: 0, updated: 0, deactivated: 0 });
    }
    expect(
      await owner("SELECT max(change_seq)::text AS n FROM contract WHERE project_id = $1", [P]),
    ).toEqual(seqBefore);
  });

  test("the phone pulls the directories of its outlet and the server takes an order by them", async () => {
    const [outlet] = await owner<{ id: string }>(
      "SELECT id FROM outlet WHERE project_id = $1 AND external_code = 'DEMO-0195'",
      [P],
    );
    await owner(
      "INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id) VALUES ($1, $2, $3, $4)",
      [T, P, USERS.fieldWorker.id, outlet?.id],
    );
    const token = await mobileToken(h, USERS.fieldWorker.email);
    const pull = await h.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/sync/pull`,
      headers: { authorization: `Bearer ${token}` },
      payload: { streams: { outlet_order_data: { cursor: null } } },
    });
    expect(pull.statusCode).toBe(200);
    const body = pull.json();
    expect(body.settings.orders).toMatchObject({ enabled: true, vat_rate: "23.00" });
    const [data] = body.streams.outlet_order_data.records;
    expect(data.outlet_id).toBe(outlet?.id);
    // The supply contract with its rules and the direct one of the hypermarket.
    const codes = data.contracts.map((c: { name: string }) => c.name).sort();
    expect(codes).toEqual(["Direct DEMO-0195", "Supply DEMO-0195"]);

    const ids = Object.fromEntries(
      (
        await owner<{ code: string; id: string }>(
          `SELECT external_code AS code, id FROM price_list WHERE project_id = $1
           UNION ALL SELECT external_code, id FROM warehouse WHERE project_id = $1
           UNION ALL SELECT external_code, id FROM contract WHERE project_id = $1
           UNION ALL SELECT external_code, id FROM product WHERE project_id = $1`,
          [P],
        )
      ).map((r) => [r.code, r.id]),
    );
    // Fizzo by the promo list of the contract's rule; milk (VAT 5 %) by the key accounts' list.
    const price = (list: string, sku: string) =>
      Number(rowsOf("orders/prices.csv").find((r) => r[0] === list && r[1] === sku)?.[2]);
    const total =
      10 * price("PL-PROMO", "SKU-0001") +
      6 * price("PL-KEY", "SKU-0062") +
      3 * price("PL-PROMO", "SKU-0113");
    const res = await h.app.inject({
      method: "PUT",
      url: `${MOBILE}/projects/${P}/orders/0d170000-0000-4000-8000-000000000001`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        outlet_id: outlet?.id,
        contract_id: ids["K-DEMO-0195"],
        warehouse_id: ids["WH-GDY"],
        price_list_id: ids["PL-KEY"],
        delivery_date: "2026-11-13",
        delivery_method: "shipment",
        promo_participation: false,
        created_on_device_at: "2026-11-12T09:30:00+01:00",
        device_total_sum: total.toFixed(2),
        lines: [
          { product_id: ids["SKU-0001"], quantity: 10, price_list_id: ids["PL-PROMO"] },
          { product_id: ids["SKU-0062"], quantity: 6, price_list_id: ids["PL-KEY"] },
          // Coffee by the rule «Coffee & Tea → PL-PROMO» of the hypermarket's contract.
          { product_id: ids["SKU-0113"], quantity: 3, price_list_id: ids["PL-PROMO"] },
        ],
      },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.json()).toMatchObject({ number: 1, currency: "PLN", prices_changed: false });
    expect(res.json().lines.map((l: { vat_rate: string }) => l.vat_rate)).toEqual([
      "23.00",
      "5.00",
      "23.00",
    ]);
    // The server took the price lists of the rules: the promo price of the file for coffee.
    expect(res.json().lines[2]).toMatchObject({
      price_list_id: ids["PL-PROMO"],
      unit_price: `${price("PL-PROMO", "SKU-0113").toFixed(2)}00`,
    });
    expect(Number(res.json().total_sum)).toBeCloseTo(total, 2);
  });
});
