// The outlet import file on the admin side (task 1.5): the template to download and the encoding
// of a chosen file for `POST /projects/{projectId}/outlets/import`. The CSV, download and encoding
// helpers serve the SKU and SKU list files too (product-file.ts).

/**
 * Known columns of the import, in the order of the API (`OUTLET_COLUMNS` of the `catalog` module);
 * any other column becomes an outlet attribute. The e2e test imports this template.
 */
export const TEMPLATE_COLUMNS = [
  "external_code",
  "name",
  "public_name",
  "address",
  "city",
  "region",
  "chain",
  "channel",
  "latitude",
  "longitude",
  "geofence_radius_m",
  "timezone",
  "active",
  "Format",
] as const;

const EXAMPLE_ROWS = [
  [
    "SHOP-001",
    "Hypermarket Centre",
    "Centre Hypermarket LLC",
    "1 Main st",
    "Warsaw",
    "Mazovia",
    "Chain A",
    "Retail",
    "52.2297",
    "21.0122",
    "",
    "",
    "true",
    "Hyper",
  ],
  [
    "SHOP-002",
    "Corner shop",
    "",
    "5 Side st",
    "Krakow",
    "Lesser Poland",
    "",
    "Traditional",
    "",
    "",
    "",
    "Europe/Warsaw",
    "true",
    "Kiosk",
  ],
];

const csvCell = (value: string) =>
  /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;

/** CSV of the rows: UTF-8 with BOM (Excel then reads it as UTF-8), comma-separated. */
export function csvText(rows: readonly (readonly string[])[]): string {
  const lines = rows.map((row) => row.map(csvCell).join(","));
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** CSV of the template. */
export function templateCsv(): string {
  return csvText([TEMPLATE_COLUMNS, ...EXAMPLE_ROWS]);
}

/** Saves `csv` as a file named `fileName` (a template). */
export function downloadCsv(fileName: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

export const TEMPLATE_FILE_NAME = "outlets-template.csv";

/** A template of an import file: its name and its CSV. */
export interface Template {
  fileName: string;
  csv: () => string;
}

export const OUTLET_TEMPLATE: Template = { fileName: TEMPLATE_FILE_NAME, csv: templateCsv };

/** Format of an import file by its name; `undefined` — not CSV or XLSX. */
export function fileFormat(name: string): "csv" | "xlsx" | undefined {
  const ext = name.toLowerCase().split(".").pop();
  return ext === "csv" || ext === "xlsx" ? ext : undefined;
}

/** Largest file the API accepts (10 MB before base64). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Base64 of the file contents, without the `data:` prefix. */
export async function fileBase64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
