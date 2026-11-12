// Writes the demo set (MVP plan «Допущения о пилотном клиенте»): the outlets of task 1.12
// (demo/outlets.csv and demo/outlets.xlsx with the same rows) and the SKU, the static list and the
// matrix of task 2.15 (demo/products.csv, demo/focus-sku.csv, demo/main-matrix.csv) with the
// recommended price `rrp` of task 5.15, and the directories of orders of task O.17 (demo/orders/).
// The rows come from fixed seeds, so a rerun gives the same files. Chains, brands, names and
// addresses are made up; no real people.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { csvText, DEMO_ORDER_FILES, demoOrderFiles } from "../src/demo-order-files.ts";

const dir = new URL("../../../demo/", import.meta.url);

/** Mulberry32: a small seeded generator, enough for test data. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const next = random(1012);
const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;

/** Cities of Pomorskie: centre, how far points go from it (degrees, kept off the sea), outlets. */
const CITIES = [
  { name: "Gdańsk", lat: 54.35, lon: 18.6, dLat: 0.045, dLon: 0.08, count: 110 },
  { name: "Gdynia", lat: 54.5, lon: 18.5, dLat: 0.04, dLon: 0.035, count: 60 },
  { name: "Sopot", lat: 54.44, lon: 18.553, dLat: 0.012, dLon: 0.01, count: 20 },
  { name: "Rumia", lat: 54.5709, lon: 18.3878, dLat: 0.012, dLon: 0.02, count: 15 },
  { name: "Reda", lat: 54.6047, lon: 18.3486, dLat: 0.01, dLon: 0.015, count: 10 },
  { name: "Wejherowo", lat: 54.6059, lon: 18.2354, dLat: 0.012, dLon: 0.025, count: 15 },
  { name: "Pruszcz Gdański", lat: 54.2622, lon: 18.6364, dLat: 0.01, dLon: 0.015, count: 12 },
  { name: "Tczew", lat: 54.0924, lon: 18.7779, dLat: 0.015, dLon: 0.025, count: 18 },
  { name: "Starogard Gdański", lat: 53.9661, lon: 18.5276, dLat: 0.012, dLon: 0.025, count: 15 },
  { name: "Kartuzy", lat: 54.3341, lon: 18.1973, dLat: 0.01, dLon: 0.015, count: 10 },
  { name: "Słupsk", lat: 54.4641, lon: 17.0285, dLat: 0.018, dLon: 0.03, count: 15 },
] as const;

/** Made-up chains: format, channel and the categories they get. Empty chain — independent shop. */
const CHAINS = [
  { chain: "Grand Basket", format: "Hypermarket", weight: 2, categories: ["A", "A", "B"] },
  { chain: "FreshWay", format: "Supermarket", weight: 5, categories: ["A", "B", "B"] },
  { chain: "Family Market", format: "Supermarket", weight: 4, categories: ["B", "B", "C"] },
  { chain: "Corner Daily", format: "Convenience", weight: 6, categories: ["B", "C", "C"] },
  { chain: "Nook 24", format: "Convenience", weight: 4, categories: ["B", "C"] },
  { chain: "", format: "Traditional", weight: 5, categories: ["C", "C", "B"] },
] as const;
const WEIGHTED = CHAINS.flatMap((c) => Array.from({ length: c.weight }, () => c));

const SHOP_WORDS = ["Pod Lipami", "Na Rogu", "Jantar", "Bursztyn", "Mewa", "Kaszub", "Przystań"];
const STREETS = [
  "ul. Lipowa",
  "ul. Klonowa",
  "ul. Morska",
  "ul. Słoneczna",
  "ul. Ogrodowa",
  "ul. Polna",
  "ul. Leśna",
  "ul. Kwiatowa",
  "ul. Spacerowa",
  "ul. Rybacka",
  "ul. Portowa",
  "ul. Bursztynowa",
  "ul. Wydmowa",
  "ul. Żeglarska",
  "ul. Kasztanowa",
  "ul. Dębowa",
  "al. Nadmorska",
  "ul. Szkolna",
];
/** Share of outlets without coordinates: their zone is the project's (ADR-0003). */
const WITHOUT_COORDINATES = 0.08;

const HEADER = [
  "external_code",
  "name",
  "address",
  "city",
  "region",
  "chain",
  "channel",
  "latitude",
  "longitude",
  "Format",
  "Category",
];

const rows: string[][] = [];
const addresses = new Set<string>();
for (const city of CITIES) {
  for (let i = 0; i < city.count; i++) {
    const c = pick(WEIGHTED);
    // One outlet per address in a city; the address in the name tells apart outlets of one chain
    // in one city, as in a real list.
    let address: string;
    do address = `${pick(STREETS)} ${1 + Math.floor(next() * 120)}`;
    while (addresses.has(`${city.name}|${address}`));
    addresses.add(`${city.name}|${address}`);
    const place = `${city.name} ${address.replace(/^(ul|al)\. /, "")}`;
    const name = c.chain === "" ? `Sklep ${pick(SHOP_WORDS)} ${place}` : `${c.chain} ${place}`;
    const located = next() >= WITHOUT_COORDINATES;
    const coordinate = (centre: number, spread: number) =>
      (centre + (next() * 2 - 1) * spread).toFixed(5);
    rows.push([
      `DEMO-${String(rows.length + 1).padStart(4, "0")}`,
      name,
      address,
      city.name,
      "Pomorskie",
      c.chain,
      c.chain === "" ? "Traditional trade" : "Modern trade",
      located ? coordinate(city.lat, city.dLat) : "",
      located ? coordinate(city.lon, city.dLon) : "",
      c.format,
      pick(c.categories),
    ]);
  }
}

const quote = (cell: string) => (/[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell);
async function writeCsv(file: string, lines: string[][]) {
  const csv = lines.map((r) => r.map(quote).join(",")).join("\r\n");
  // UTF-8 with BOM: Excel opens it with the Polish letters intact.
  await writeFile(new URL(file, dir), `﻿${csv}\r\n`);
}
await writeCsv("outlets.csv", [HEADER, ...rows]);

// The zip inside XLSX stores the time of writing, so the file is written only if its rows change:
// a rerun with the same rows leaves git clean.
const xlsx = new URL("outlets.xlsx", dir);
const lines = [HEADER, ...rows];
if (!(await sameRows(xlsx, lines))) {
  const workbook = new ExcelJS.Workbook();
  workbook.created = workbook.modified = new Date("2026-10-19T00:00:00Z");
  workbook.addWorksheet("Outlets").addRows(lines);
  await writeFile(xlsx, Buffer.from(await workbook.xlsx.writeBuffer()));
}

async function sameRows(file: URL, expected: string[][]): Promise<boolean> {
  const existing = new ExcelJS.Workbook();
  try {
    await existing.xlsx.load((await readFile(file)) as unknown as ExcelJS.Buffer);
  } catch {
    return false; // no file yet or not a workbook
  }
  const actual: string[][] = [];
  existing.worksheets[0]?.eachRow((row) => {
    actual.push(expected[0]?.map((_, i) => String(row.getCell(i + 1).value ?? "")) ?? []);
  });
  return JSON.stringify(actual) === JSON.stringify(expected);
}

console.log(`wrote ${rows.length} outlets to ${dir.pathname}`);

// SKU (task 2.15): a generator of their own, so the outlets above stay as they were.
const nextSku = random(2015);

/**
 * Made-up brands of a category: the product lines, the sizes each line comes in and the recommended
 * retail price of each size in PLN (task 5.15: the attribute `rrp` for the report «Prices»).
 */
const FAMILIES = [
  {
    category: "Soft drinks",
    brand: "Fizzo",
    lines: ["Cola", "Cola Zero", "Orange", "Lemon-Lime", "Cherry Cola"],
    sizes: ["0.33 l", "0.5 l", "1.5 l"],
    rrp: ["3.49", "4.49", "7.99"],
  },
  {
    category: "Soft drinks",
    brand: "Bubbla",
    lines: ["Tonic", "Ginger Ale", "Iced Tea Peach", "Iced Tea Lemon"],
    sizes: ["0.5 l", "1.5 l"],
    rrp: ["3.99", "6.99"],
  },
  {
    category: "Water",
    brand: "Aqua Mora",
    lines: ["Still", "Sparkling", "Lightly Sparkling"],
    sizes: ["0.5 l", "1.5 l", "5 l"],
    rrp: ["1.99", "2.99", "7.49"],
  },
  {
    category: "Water",
    brand: "Krystal",
    lines: ["Still", "Sparkling", "Lemon Flavoured"],
    sizes: ["0.5 l", "1.5 l"],
    rrp: ["1.79", "2.49"],
  },
  {
    category: "Juice",
    brand: "Orchard Lane",
    lines: ["Apple", "Orange", "Multifruit", "Tomato", "Apple-Mint"],
    sizes: ["0.3 l", "1 l"],
    rrp: ["2.99", "6.49"],
  },
  {
    category: "Juice",
    brand: "Sunny Hill",
    lines: ["Orange", "Grapefruit", "Carrot-Apple", "Blackcurrant", "Mango", "Pineapple"],
    sizes: ["0.2 l", "1 l"],
    rrp: ["2.49", "5.99"],
  },
  {
    category: "Dairy",
    brand: "Meadow Farm",
    lines: ["Milk 2%", "Milk 3.2%", "Kefir", "Buttermilk"],
    sizes: ["0.5 l", "1 l"],
    rrp: ["2.99", "4.49"],
  },
  {
    category: "Dairy",
    brand: "Meadow Farm",
    lines: ["Natural Yogurt", "Strawberry Yogurt", "Vanilla Yogurt", "Greek Yogurt"],
    sizes: ["150 g", "400 g"],
    rrp: ["1.99", "4.99"],
  },
  {
    category: "Snacks",
    brand: "Crunchy Bay",
    lines: ["Salted Chips", "Paprika Chips", "Onion Chips", "Cheese Puffs", "Pretzels"],
    sizes: ["70 g", "140 g"],
    rrp: ["4.49", "7.99"],
  },
  {
    category: "Snacks",
    brand: "Nutty",
    lines: ["Salted Peanuts", "Mixed Nuts", "Roasted Almonds", "Cashews"],
    sizes: ["100 g", "200 g"],
    rrp: ["5.49", "9.99"],
  },
  {
    category: "Confectionery",
    brand: "Choco Duna",
    lines: ["Milk Chocolate", "Dark Chocolate", "Hazelnut Chocolate", "Caramel Bar", "Wafer"],
    sizes: ["40 g", "100 g"],
    rrp: ["3.49", "6.99"],
  },
  {
    category: "Confectionery",
    brand: "Gummi Gang",
    lines: ["Bears", "Sour Worms", "Fruit Rings", "Cola Bottles"],
    sizes: ["90 g", "200 g"],
    rrp: ["3.99", "7.49"],
  },
  {
    category: "Coffee & Tea",
    brand: "Kawa Port",
    lines: ["Ground Classic", "Ground Intense", "Instant Gold", "Beans Espresso"],
    sizes: ["100 g", "250 g"],
    rrp: ["9.99", "21.99"],
  },
  {
    category: "Coffee & Tea",
    brand: "Leafwell",
    lines: ["Black Tea", "Green Tea", "Fruit Tea", "Mint Tea"],
    sizes: ["20 bags", "50 bags"],
    rrp: ["6.49", "13.99"],
  },
  {
    category: "Energy drinks",
    brand: "Volt",
    lines: ["Original", "Sugar Free", "Mango"],
    sizes: ["0.25 l", "0.5 l"],
    rrp: ["4.99", "7.99"],
  },
  {
    category: "Breakfast",
    brand: "Morning Oat",
    lines: ["Oat Flakes", "Corn Flakes", "Honey Granola", "Choco Balls"],
    sizes: ["250 g", "500 g"],
    rrp: ["4.99", "8.99"],
  },
  {
    category: "Confectionery",
    brand: "Biscotto",
    lines: ["Butter Cookies", "Chocolate Chip Cookies", "Oat Cookies", "Cream Sandwich"],
    sizes: ["150 g", "300 g"],
    rrp: ["5.49", "9.49"],
  },
] as const;

const PRODUCT_HEADER = ["external_code", "name", "brand", "category", "volume", "rrp"];
const products: string[][] = [];
for (const f of FAMILIES) {
  f.lines.forEach((line, l) => {
    f.sizes.forEach((size, i) => {
      const code = `SKU-${String(products.length + 1).padStart(4, "0")}`;
      // Lines after the third are a premium: 0.50 PLN more.
      const rrp = (Number(f.rrp[i]) + (l >= 3 ? 0.5 : 0)).toFixed(2);
      products.push([code, `${f.brand} ${line} ${size}`, f.brand, f.category, size, rrp]);
    });
  });
}

/**
 * Where SKU are sold, from the smallest outlet up: «сеть × формат» in the MVP plan. Each SKU gets
 * one reach; per visit that makes 30 SKU in a traditional shop, 60 at a convenience store, 90 in
 * a supermarket and 100 in a hypermarket (the plan assumes 30–100).
 */
const REACH = [
  { name: "everywhere", count: 30, formats: [] as string[] },
  { name: "convenience+", count: 20, formats: ["Convenience", "Supermarket", "Hypermarket"] },
  { name: "supermarket+", count: 25, formats: ["Supermarket", "Hypermarket"] },
  { name: "hypermarket", count: 15, formats: ["Hypermarket"] },
  // Chain exclusives: the rest of SKU go to one chain each, in its format.
  ...CHAINS.filter((c) => c.chain !== "").map((c) => ({
    name: c.chain,
    count: { Hypermarket: 10, Supermarket: 15, Convenience: 10 }[c.format as string] ?? 0,
    formats: [c.format as string],
    chain: c.chain as string,
  })),
];

// Fisher–Yates with the seed: each reach gets SKU of every category, not one brand.
const order = products.map((p) => p[0] as string);
for (let i = order.length - 1; i > 0; i--) {
  const j = Math.floor(nextSku() * (i + 1));
  [order[i], order[j]] = [order[j] as string, order[i] as string];
}
const reached = REACH.reduce((n, r) => n + r.count, 0);
if (reached !== order.length) throw new Error(`the reaches take ${reached} SKU of ${order.length}`);

// The matrix file of ADR-0030: product_code, outlet_code, then outlet attributes — the standard
// `chain` and the extra `Format`. An empty cell matches any value.
const MATRIX_HEADER = ["product_code", "outlet_code", "chain", "Format"];
const matrix: string[][] = [];
const byReach = new Map<string, string[]>();
let taken = 0;
for (const r of REACH) {
  const codes = order.slice(taken, taken + r.count).sort();
  taken += r.count;
  byReach.set(r.name, codes);
  for (const code of codes) {
    if (r.formats.length === 0) matrix.push([code, "", "", ""]);
    for (const format of r.formats) matrix.push([code, "", "chain" in r ? r.chain : "", format]);
  }
}
// A launch in three pilot outlets: two hypermarket SKU also go to the first FreshWay supermarkets
// of Gdańsk (rules by outlet code).
const pilotOutlets = rows
  .filter((r) => r[3] === "Gdańsk" && r[5] === "FreshWay")
  .slice(0, 3)
  .map((r) => r[0] as string);
for (const code of byReach.get("hypermarket")?.slice(0, 2) ?? []) {
  for (const outlet of pilotOutlets) matrix.push([code, outlet, "", ""]);
}

// The static list: 20 focus SKU checked in big stores, from those sold in most outlets.
const focus = [
  ...(byReach.get("everywhere")?.slice(0, 12) ?? []),
  ...(byReach.get("convenience+")?.slice(0, 8) ?? []),
].sort();

await writeCsv("products.csv", [PRODUCT_HEADER, ...products]);
await writeCsv("focus-sku.csv", [["product_code"], ...focus.map((c) => [c])]);
await writeCsv("main-matrix.csv", [MATRIX_HEADER, ...matrix]);
console.log(
  `wrote ${products.length} SKU, ${focus.length} focus SKU and ${matrix.length} matrix rules`,
);

// Directories of orders (task O.17, ADR-0142) over the same outlets and SKU, in the files of the
// import (ADR-0130): `demoOrderFiles` builds them, the command `seed-demo-orders` builds the same
// from a project.
const orderFiles = demoOrderFiles(
  rows.map(([external_code = "", name = "", , city = "", , chain = ""]) => ({
    external_code,
    name,
    city,
    chain,
  })),
  products.map(
    ([external_code = "", name = "", brand = "", category = "", volume = "", rrp = ""]) => ({
      external_code,
      name,
      brand,
      category,
      volume,
      rrp,
    }),
  ),
);
await mkdir(new URL("orders/", dir), { recursive: true });
for (const [file] of DEMO_ORDER_FILES) {
  await writeFile(new URL(`orders/${file}`, dir), csvText(orderFiles[file]));
}
console.log(
  `wrote the order directories: ${orderFiles["contracts.csv"].length - 1} contracts, ${orderFiles["prices.csv"].length - 1} prices`,
);
