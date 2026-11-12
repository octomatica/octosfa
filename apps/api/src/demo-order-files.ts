// The directories of orders of the demo set (task O.17, ADR-0142) over its outlets and SKU, in the
// files of the import (ADR-0130). Pure: the generator writes them to demo/orders/ from
// demo/outlets.csv and demo/products.csv, `seed-demo-orders` builds the same from a project.
/** What a file of the outlets gives the directories. */
export interface DemoOutlet {
  external_code: string;
  name: string;
  city: string | null;
  chain: string | null;
}

/** What a file of the SKU gives them: `volume` and `rrp` are attributes of the demo SKU. */
export interface DemoProduct {
  external_code: string;
  name: string;
  brand: string | null;
  category: string | null;
  volume: string | null;
  rrp: string | null;
}

/** The import route of each file: SKU go through the file of SKU, the rest — by directory. */
export const DEMO_ORDER_FILES = [
  ["products-order-data.csv", "products"],
  ["product-groups.csv", "product-groups"],
  ["product-group-members.csv", "product-group-members"],
  ["price-lists.csv", "price-lists"],
  ["prices.csv", "prices"],
  ["warehouses.csv", "warehouses"],
  ["stock.csv", "stock"],
  ["counterparties.csv", "counterparties"],
  ["contracts.csv", "contracts"],
  ["contract-price-rules.csv", "contract-price-rules"],
  ["promos.csv", "promos"],
  ["promo-outlets.csv", "promo-outlets"],
  ["closed-days.csv", "closed-days"],
] as const;

export type DemoOrderFile = (typeof DEMO_ORDER_FILES)[number][0];

/** The settings «Заказы» of the demo project: everything on, VAT of Poland (ADR-0142 п. 4). */
export const DEMO_ORDER_SETTINGS = {
  enabled: true,
  vat_rate: "23",
  allow_price_list_edit: true,
  allow_warehouse_edit: true,
  discount_edit: true,
  delivery_type_enabled: true,
  promo_enabled: true,
} as const;

/** Mulberry32, as the generator of the demo set: a small seeded generator for test data. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const slug = (text: string) =>
  text
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
const money = (n: number) => n.toFixed(2);

/** VAT 5 % for food staples; other SKU take the rate of the project (an empty cell). */
const REDUCED_VAT = new Set(["Dairy", "Juice", "Breakfast"]);
/** Price lists that contracts take by group: 15 % below the base. */
const PROMO_GROUPS = ["G-COFFEE-TEA", "G-SOFT-DRINKS-FIZZO"];
/** North of the Tricity is served from Gdynia, the rest from Gdańsk. */
const FROM_GDYNIA = new Set(["Gdynia", "Sopot", "Rumia", "Reda", "Wejherowo", "Kartuzy", "Słupsk"]);
/** Public holidays of the season when every outlet is closed. */
const HOLIDAYS = ["2026-12-24", "2026-12-25", "2026-12-26", "2027-01-01", "2027-01-06"];
/** The route of demo2 (demo/visit-plan.csv): its outlets get the promos and a Fizzo price. */
const ROUTE_CITY = "Rumia";
/** Without the recommended price the base price is this, PLN. */
const NO_RRP = 5;

/** Weight of one piece in kg from the size: a litre of drink weighs about a kilo with the pack. */
export function weightOf(size: string | null): string {
  const [amount = "0", unit] = (size ?? "").split(" ");
  const n = Number(amount);
  if (!Number.isFinite(n)) return "0.000";
  if (unit === "l") return (n * 1.05).toFixed(3);
  if (unit === "g") return ((n * 1.1) / 1000).toFixed(3);
  if (unit === "bags") return (n * 0.0025).toFixed(3); // tea bags with the box
  return "0.000";
}

const groupOf = (p: DemoProduct) => `G-${slug(p.category ?? "Other")}`;
const brandGroupOf = (p: DemoProduct) => `${groupOf(p)}-${slug(p.brand ?? "Other")}`;

/**
 * The files of the directories of orders over [outlets] and [products], header first. SKU and
 * outlets go in the order of their codes, so the same set always gives the same files.
 */
export function demoOrderFiles(
  outlets: readonly DemoOutlet[],
  products: readonly DemoProduct[],
): Record<DemoOrderFile, string[][]> {
  const byCode = <T extends { external_code: string }>(rows: readonly T[]) =>
    [...rows].sort((a, b) => (a.external_code < b.external_code ? -1 : 1));
  const skus = byCode(products);
  const shops = byCode(outlets);

  const productData = [["external_code", "name", "weight_kg", "vat_rate"]];
  for (const p of skus) {
    const reduced = REDUCED_VAT.has(p.category ?? "");
    productData.push([p.external_code, p.name, weightOf(p.volume), reduced ? "5" : ""]);
  }

  // Groups: the category, under it the brand, in the order the SKU first name them.
  const groups = [["external_code", "name", "parent_code", "sort_index"]];
  const members = [["group_code", "product_code"]];
  const brandsOf = new Map<string, Set<string>>();
  for (const p of skus) {
    const category = p.category ?? "Other";
    if (!brandsOf.has(category)) brandsOf.set(category, new Set());
    brandsOf.get(category)?.add(p.brand ?? "Other");
  }
  [...brandsOf].forEach(([category, brands], c) => {
    const parent = `G-${slug(category)}`;
    groups.push([parent, category, "", String(c + 1)]);
    [...brands].forEach((brand, b) => {
      groups.push([`${parent}-${slug(brand)}`, brand, parent, String(b + 1)]);
    });
  });
  // A contract rule matches only the groups a SKU is linked to directly (spec §8, not the
  // ancestors), so the SKU of a category with a rule are members of the category itself too.
  for (const p of skus) {
    members.push([brandGroupOf(p), p.external_code]);
    if (PROMO_GROUPS.includes(groupOf(p))) members.push([groupOf(p), p.external_code]);
  }

  // Price lists: the base one for independent shops, key accounts for the chains (5 % less), promo
  // prices for the groups contracts take them for.
  const priceLists = [
    ["external_code", "name"],
    ["PL-BASE", "Base prices"],
    ["PL-KEY", "Key accounts"],
    ["PL-PROMO", "Promo prices"],
  ];
  const prices = [["price_list_code", "product_code", "price"]];
  for (const p of skus) {
    const vat = REDUCED_VAT.has(p.category ?? "") ? 1.05 : 1.23;
    const rrp = Number(p.rrp);
    // Net wholesale price: about 72 % of the recommended retail price without VAT.
    const base = p.rrp && Number.isFinite(rrp) ? Math.round((rrp / vat) * 72) / 100 : NO_RRP;
    prices.push(["PL-BASE", p.external_code, money(base)]);
    prices.push(["PL-KEY", p.external_code, money(base * 0.95)]);
    if (PROMO_GROUPS.includes(groupOf(p)) || PROMO_GROUPS.includes(brandGroupOf(p))) {
      prices.push(["PL-PROMO", p.external_code, money(base * 0.85)]);
    }
  }

  // Warehouses: Gdańsk has every SKU, Gdynia every SKU but each fifth; about one in ten is out.
  const nextStock = random(4300);
  const warehouses = [
    ["external_code", "name"],
    ["WH-GDA", "Gdańsk warehouse"],
    ["WH-GDY", "Gdynia warehouse"],
  ];
  const stock = [["warehouse_code", "product_code", "quantity"]];
  for (const [code, every] of [
    ["WH-GDA", 0],
    ["WH-GDY", 5],
  ] as const) {
    skus.forEach((p, i) => {
      const quantity = nextStock() < 0.1 ? 0 : 10 + Math.floor(nextStock() * 490);
      if (every === 0 || (i + 1) % every !== 0)
        stock.push([code, p.external_code, String(quantity)]);
    });
  }

  const counterparties = [["external_code", "name"]];
  for (const chain of new Set(shops.map((o) => o.chain ?? "").filter((c) => c !== ""))) {
    counterparties.push([`CP-${slug(chain)}`, `${chain} sp. z o.o.`]);
  }
  const contracts = [
    [
      "external_code",
      "name",
      "outlet_code",
      "counterparty_code",
      "price_list_code",
      "warehouse_code",
      "active",
    ],
  ];
  const rules = [["contract_code", "group_code", "price_list_code"]];
  const promoOutlets = [["promo_code", "outlet_code"]];
  const closedDays = [["outlet_code", "date"]];
  const groupCodes = new Set(groups.map((g) => g[0]));
  let firstOnRoute = true;
  for (const o of shops) {
    const code = o.external_code;
    const chain = o.chain ?? "";
    const counterparty = chain === "" ? `CP-${code}` : `CP-${slug(chain)}`;
    if (chain === "") counterparties.push([counterparty, `${o.name} s.c.`]);
    const warehouse = FROM_GDYNIA.has(o.city ?? "") ? "WH-GDY" : "WH-GDA";
    const contract = `K-${code}`;
    const priceList = chain === "" ? "PL-BASE" : "PL-KEY";
    contracts.push([contract, `Supply ${code}`, code, counterparty, priceList, warehouse, "true"]);
    // A hypermarket also buys directly at base prices, the warehouse picked on the phone.
    if (chain === "Grand Basket") {
      contracts.push([
        `${contract}-D`,
        `Direct ${code}`,
        code,
        counterparty,
        "PL-BASE",
        "",
        "true",
      ]);
      if (groupCodes.has("G-COFFEE-TEA")) rules.push([contract, "G-COFFEE-TEA", "PL-PROMO"]);
    }
    if (o.city === ROUTE_CITY) {
      if (groupCodes.has("G-SOFT-DRINKS-FIZZO")) {
        rules.push([contract, "G-SOFT-DRINKS-FIZZO", "PL-PROMO"]);
      }
      promoOutlets.push(["PR-NEW-YEAR", code]);
      // One ended contract on the route of demo2: the phone shows it as not selectable.
      if (firstOnRoute) {
        contracts.push([
          `${contract}-OLD`,
          `Old supply ${code}`,
          code,
          counterparty,
          "PL-BASE",
          "",
          "false",
        ]);
        firstOnRoute = false;
      }
    }
    if (chain === "Grand Basket" || o.city === ROUTE_CITY) promoOutlets.push(["PR-WINTER", code]);
    for (const day of HOLIDAYS) closedDays.push([code, day]);
  }
  const promos = [
    ["external_code", "name", "starts_on", "ends_on"],
    ["PR-WINTER", "Winter display", "2026-11-01", "2027-02-28"],
    ["PR-NEW-YEAR", "New Year party", "2026-12-01", "2027-01-15"],
  ];

  return {
    "products-order-data.csv": productData,
    "product-groups.csv": groups,
    "product-group-members.csv": members,
    "price-lists.csv": priceLists,
    "prices.csv": prices,
    "warehouses.csv": warehouses,
    "stock.csv": stock,
    "counterparties.csv": counterparties,
    "contracts.csv": contracts,
    "contract-price-rules.csv": rules,
    "promos.csv": promos,
    "promo-outlets.csv": promoOutlets,
    "closed-days.csv": closedDays,
  };
}

const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);

/** A CSV as the demo files are: UTF-8 with BOM (Excel keeps the Polish letters), CRLF. */
export function csvText(lines: readonly (readonly string[])[]): string {
  return `﻿${lines.map((r) => r.map(quote).join(",")).join("\r\n")}\r\n`;
}
