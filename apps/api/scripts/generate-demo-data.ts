// Writes the outlets of the demo set (task 1.12, MVP plan «Допущения о пилотном клиенте»):
// demo/outlets.csv and demo/outlets.xlsx with the same rows. The rows come from a fixed seed, so a
// rerun gives the same outlets. Chains, names and addresses are made up; no real people.
import { writeFile } from "node:fs/promises";
import ExcelJS from "exceljs";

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
for (const city of CITIES) {
  for (let i = 0; i < city.count; i++) {
    const c = pick(WEIGHTED);
    const street = pick(STREETS);
    // The street in the name tells apart outlets of one chain in one city, as in a real list.
    const place = street.replace(/^(ul|al)\. /, "");
    const name = c.chain === "" ? `Sklep ${pick(SHOP_WORDS)}` : `${c.chain} ${city.name} ${place}`;
    const located = next() >= WITHOUT_COORDINATES;
    const coordinate = (centre: number, spread: number) =>
      (centre + (next() * 2 - 1) * spread).toFixed(5);
    rows.push([
      `DEMO-${String(rows.length + 1).padStart(4, "0")}`,
      name,
      `${street} ${1 + Math.floor(next() * 120)}`,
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
const csv = [HEADER, ...rows].map((r) => r.map(quote).join(",")).join("\r\n");
// UTF-8 with BOM: Excel opens it with the Polish letters intact.
await writeFile(new URL("outlets.csv", dir), `﻿${csv}\r\n`);

const workbook = new ExcelJS.Workbook();
// Fixed dates: a rerun changes the file only if the rows change.
workbook.created = workbook.modified = new Date("2026-10-19T00:00:00Z");
const sheet = workbook.addWorksheet("Outlets");
sheet.addRows([HEADER, ...rows]);
await writeFile(new URL("outlets.xlsx", dir), Buffer.from(await workbook.xlsx.writeBuffer()));

console.log(`wrote ${rows.length} outlets to ${dir.pathname}`);
