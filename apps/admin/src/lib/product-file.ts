// The SKU and SKU list import files on the admin side (task 2.5, ADR-0030): the templates to
// download. Choosing, checking and encoding a file is the same as for outlets (outlet-file.ts).
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { csvText, type Template } from "./outlet-file";

export type ListKind = components["schemas"]["ProductListKind"];

/**
 * Known columns of the SKU import, in the order of the API (`PRODUCT_COLUMNS` of the `catalog`
 * module); any other column becomes a SKU attribute. `volume` is lowercase: the SKU row of the app shows
 * the attribute with exactly this key (RFC-4 «Строка SKU»). The e2e test imports this template.
 */
export const PRODUCT_TEMPLATE_COLUMNS = [
  "external_code",
  "name",
  "brand",
  "category",
  "weight_kg",
  "vat_rate",
  "active",
  "volume",
] as const;

const PRODUCT_EXAMPLE_ROWS = [
  ["SKU-001", "Cola 0.5 l", "Fizzy", "Drinks", "0.52", "20", "true", "0.5 l"],
  ["SKU-002", "Chips 100 g", "Crunch", "Snacks", "0.1", "", "true", "100 g"],
];

export const PRODUCT_TEMPLATE: Template = {
  fileName: "products-template.csv",
  csv: () => csvText([PRODUCT_TEMPLATE_COLUMNS, ...PRODUCT_EXAMPLE_ROWS]),
};

/**
 * Columns of a list file by kind (ADR-0030 п. 3–4). A matrix rule names an outlet by
 * `outlet_code` or compares outlet attributes (`chain`, `channel` here; also `city`, `region` and
 * the extra outlet columns); an empty cell matches any value.
 */
export const LIST_TEMPLATE_COLUMNS: Record<ListKind, readonly string[]> = {
  static: ["product_code"],
  matrix: ["outlet_code", "product_code", "chain", "channel"],
};

const LIST_EXAMPLE_ROWS: Record<ListKind, string[][]> = {
  static: [["SKU-001"], ["SKU-002"]],
  // Every outlet of «Chain A» in the «Retail» channel, and one outlet by its code.
  matrix: [
    ["", "SKU-001", "Chain A", "Retail"],
    ["SHOP-002", "SKU-002", "", ""],
  ],
};

export const LIST_TEMPLATES: Record<ListKind, Template> = {
  static: {
    fileName: "static-list-template.csv",
    csv: () => csvText([LIST_TEMPLATE_COLUMNS.static, ...LIST_EXAMPLE_ROWS.static]),
  },
  matrix: {
    fileName: "matrix-template.csv",
    csv: () => csvText([LIST_TEMPLATE_COLUMNS.matrix, ...LIST_EXAMPLE_ROWS.matrix]),
  },
};

// Getters: the label is read in the current language each time (ADR-0094).
export const LIST_KIND_LABELS: Record<ListKind, string> = {
  get static() {
    return t().listKinds.static;
  },
  get matrix() {
    return t().listKinds.matrix;
  },
};
