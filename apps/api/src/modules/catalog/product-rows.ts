// Meaning of the columns of a SKU file (task 2.5, RFC-0 «Справочники проекта», ADR-0030 п. 1): the
// same rules as the outlet file. Known columns are fields of the SKU; any other column is an extra
// attribute (`product_attribute`) named by its header. Pure: no database.

import { messages } from "../../i18n/index.ts";
import {
  MAX_TEXT,
  normaliseHeader,
  parseBoolean,
  type RowError,
  type RowErrorCode,
} from "./rows.ts";
import { FileError, type Table } from "./table.ts";

/** Known columns in the order of the file template. Headers match ignoring case and spaces. */
export const PRODUCT_COLUMNS = [
  "external_code",
  "name",
  "brand",
  "category",
  "weight_kg",
  "vat_rate",
  "active",
] as const;

export type ProductColumn = (typeof PRODUCT_COLUMNS)[number];

const REQUIRED: readonly ProductColumn[] = ["external_code", "name"];

/** A SKU as the file describes it. `undefined` — the column is not in the file: keep as is. */
export interface ProductInput {
  row: number;
  externalCode: string;
  name: string;
  /** `null` — empty cell: the field is cleared. */
  brand?: string | null;
  category?: string | null;
  /** Weight of one unit, kg, a decimal string with a dot; empty cell — `"0"` (RFC-7, spec §5.2). */
  weightKg?: string;
  /** VAT rate, %, a decimal string with a dot; `null` — empty cell: the rate of the project. */
  vatRate?: string | null;
  active?: boolean;
  /** Values by attribute key; `null` — empty cell: the attribute is removed from the SKU. */
  attributes: Record<string, string | null>;
}

export interface ProductRows {
  products: ProductInput[];
  /** Extra columns: key and display name (the header, trimmed). */
  attributes: { key: string; name: string }[];
  errors: RowError[];
}

/** `numeric(12,3)`: up to 9 whole digits and 3 decimals. */
const WEIGHT = /^(\d{1,9})(?:[.,](\d{1,3}))?$/;
/**
 * A VAT rate as typed, `numeric(5,2)` from 0 to below 100: up to 2 whole digits and 2 decimals, a
 * point or a comma. One rule for the SKU file and the rate of the project (`orders`, ADR-0135 п. 1).
 */
export const VAT_RATE = /^(\d{1,2})(?:[.,](\d{1,2}))?$/;

/** A decimal cell as a string with a dot, without leading and trailing zeros; `undefined` — no match. */
function parseDecimal(value: string, shape: RegExp): string | undefined {
  const m = shape.exec(value);
  if (!m) return undefined;
  return canonicalDecimal(m[2] ? `${m[1]}.${m[2]}` : (m[1] ?? ""));
}

/** `"001.500"` → `"1.5"`, `"2.000"` → `"2"`: how a stored `numeric` and a cell compare and show. */
export function canonicalDecimal(value: string): string {
  const [whole = "0", fraction = ""] = value.split(".");
  const w = whole.replace(/^0+(?=\d)/, "");
  const f = fraction.replace(/0+$/, "");
  return f === "" ? w : `${w}.${f}`;
}

const KNOWN = new Map<string, ProductColumn>(PRODUCT_COLUMNS.map((c) => [c, c]));

interface ColumnMap {
  known: Map<ProductColumn, number>;
  extra: { index: number; key: string }[];
}

function mapColumns(header: string[]): ColumnMap {
  const known = new Map<ProductColumn, number>();
  const extra: ColumnMap["extra"] = [];
  const seen = new Set<string>();
  header.forEach((raw, index) => {
    const name = raw.trim();
    if (name === "") return;
    const column = KNOWN.get(normaliseHeader(name));
    const id = column ?? name;
    if (seen.has(id)) throw new FileError(messages().file.columnTwice(name));
    seen.add(id);
    if (column) known.set(column, index);
    else if (name.length > MAX_TEXT) throw new FileError(messages().file.columnNameTooLong);
    else extra.push({ index, key: name });
  });
  const missing = REQUIRED.filter((c) => !known.has(c));
  if (missing.length > 0) {
    throw new FileError(messages().file.missingColumns(missing));
  }
  return { known, extra };
}

/**
 * SKU of the file and the errors of its rows. A row with an error is skipped as a whole; the other
 * rows are imported. Throws `FileError` if the header does not allow reading any row.
 */
export function productRows(table: Table): ProductRows {
  const columns = mapColumns(table.header);
  const products: ProductInput[] = [];
  const errors: RowError[] = [];
  const codes = new Map<string, number>();
  const headerOf = (c: ProductColumn) => table.header[columns.known.get(c) ?? -1]?.trim() ?? c;

  const m = messages();
  for (const { row, cells } of table.rows) {
    const rowErrors: RowError[] = [];
    const fail = (column: string, code: RowErrorCode, message: string) =>
      rowErrors.push({ row, column, code, message });
    const text = (c: ProductColumn): string | undefined => {
      const index = columns.known.get(c);
      if (index === undefined) return undefined;
      const value = (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) fail(headerOf(c), "too_long", m.file.tooLong(MAX_TEXT));
      return value;
    };

    const externalCode = text("external_code") ?? "";
    const name = text("name") ?? "";
    if (externalCode === "") fail(headerOf("external_code"), "required", m.catalog.skuCodeRequired);
    if (name === "") fail(headerOf("name"), "required", m.catalog.skuNameRequired);
    if (externalCode !== "") {
      const first = codes.get(externalCode);
      if (first !== undefined) {
        fail(headerOf("external_code"), "duplicate_code", m.file.sameCodeInRow(first));
      } else codes.set(externalCode, row);
    }

    const product: ProductInput = { row, externalCode, name, attributes: {} };
    const brand = text("brand");
    if (brand !== undefined) product.brand = brand === "" ? null : brand;
    const category = text("category");
    if (category !== undefined) product.category = category === "" ? null : category;
    const weight = text("weight_kg");
    if (weight !== undefined) {
      const value = weight === "" ? "0" : parseDecimal(weight, WEIGHT);
      if (value === undefined) fail(headerOf("weight_kg"), "invalid_number", m.catalog.notWeight);
      else product.weightKg = value;
    }
    const vat = text("vat_rate");
    if (vat !== undefined) {
      const value = vat === "" ? null : parseDecimal(vat, VAT_RATE);
      if (value === undefined) fail(headerOf("vat_rate"), "invalid_number", m.catalog.notVatRate);
      else product.vatRate = value;
    }

    const active = text("active");
    if (active) {
      const value = parseBoolean(active);
      if (value === undefined) fail(headerOf("active"), "invalid_active", m.file.trueOrFalse);
      else product.active = value;
    }

    for (const { index, key } of columns.extra) {
      const value = (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) fail(key, "too_long", m.file.tooLong(MAX_TEXT));
      product.attributes[key] = value === "" ? null : value;
    }

    if (rowErrors.length > 0) errors.push(...rowErrors);
    else products.push(product);
  }
  return {
    products,
    attributes: columns.extra.map(({ key }) => ({ key, name: key })),
    errors,
  };
}

/** Stored fields of a SKU that the import writes. */
export interface ProductValues {
  name: string;
  brand: string | null;
  category: string | null;
  /** Decimal strings as `numeric` returns them (`"1.500"`); compared by `canonicalDecimal`. */
  weightKg: string;
  vatRate: string | null;
  attributes: Record<string, string>;
  active: boolean;
}

/**
 * Values of the SKU after the row: a new one if `stored` is undefined. A column missing from the
 * file keeps the stored value, an empty cell clears it (ADR-0030 п. 1).
 */
export function mergeProduct(
  stored: ProductValues | undefined,
  input: ProductInput,
): ProductValues {
  const attributes = { ...(stored?.attributes ?? {}) };
  for (const [key, value] of Object.entries(input.attributes)) {
    if (value === null) delete attributes[key];
    else attributes[key] = value;
  }
  return {
    name: input.name,
    brand: input.brand === undefined ? (stored?.brand ?? null) : input.brand,
    category: input.category === undefined ? (stored?.category ?? null) : input.category,
    weightKg: input.weightKg ?? stored?.weightKg ?? "0",
    vatRate: input.vatRate === undefined ? (stored?.vatRate ?? null) : input.vatRate,
    attributes,
    active: input.active ?? stored?.active ?? true,
  };
}

/** Whether two SKU have the same values; attribute order does not matter. */
export function sameProduct(a: ProductValues, b: ProductValues): boolean {
  const ka = Object.keys(a.attributes);
  return (
    a.name === b.name &&
    a.brand === b.brand &&
    a.category === b.category &&
    canonicalDecimal(a.weightKg) === canonicalDecimal(b.weightKg) &&
    (a.vatRate === null
      ? b.vatRate === null
      : b.vatRate !== null && canonicalDecimal(a.vatRate) === canonicalDecimal(b.vatRate)) &&
    a.active === b.active &&
    ka.length === Object.keys(b.attributes).length &&
    ka.every((k) => a.attributes[k] === b.attributes[k])
  );
}
