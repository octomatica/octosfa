// Meaning of the columns of a SKU file (task 2.5, RFC-0 «Справочники проекта», ADR-0030 п. 1): the
// same rules as the outlet file. Known columns are fields of the SKU; any other column is an extra
// attribute (`product_attribute`) named by its header. Pure: no database.
import {
  MAX_TEXT,
  normaliseHeader,
  parseBoolean,
  type RowError,
  type RowErrorCode,
} from "./rows.ts";
import { FileError, type Table } from "./table.ts";

/** Known columns in the order of the file template. Headers match ignoring case and spaces. */
export const PRODUCT_COLUMNS = ["external_code", "name", "brand", "category", "active"] as const;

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
    if (seen.has(id)) throw new FileError(`Column «${name}» appears twice in the first row`);
    seen.add(id);
    if (column) known.set(column, index);
    else if (name.length > MAX_TEXT) throw new FileError("A column name is too long");
    else extra.push({ index, key: name });
  });
  const missing = REQUIRED.filter((c) => !known.has(c));
  if (missing.length > 0) {
    throw new FileError(`Required columns are missing: ${missing.join(", ")}`);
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

  for (const { row, cells } of table.rows) {
    const rowErrors: RowError[] = [];
    const fail = (column: string, code: RowErrorCode, message: string) =>
      rowErrors.push({ row, column, code, message });
    const text = (c: ProductColumn): string | undefined => {
      const index = columns.known.get(c);
      if (index === undefined) return undefined;
      const value = (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) fail(headerOf(c), "too_long", `At most ${MAX_TEXT} characters`);
      return value;
    };

    const externalCode = text("external_code") ?? "";
    const name = text("name") ?? "";
    if (externalCode === "")
      fail(headerOf("external_code"), "required", "The SKU code is required");
    if (name === "") fail(headerOf("name"), "required", "The SKU name is required");
    if (externalCode !== "") {
      const first = codes.get(externalCode);
      if (first !== undefined) {
        fail(
          headerOf("external_code"),
          "duplicate_code",
          `The same code is already in row ${first}`,
        );
      } else codes.set(externalCode, row);
    }

    const product: ProductInput = { row, externalCode, name, attributes: {} };
    const brand = text("brand");
    if (brand !== undefined) product.brand = brand === "" ? null : brand;
    const category = text("category");
    if (category !== undefined) product.category = category === "" ? null : category;

    const active = text("active");
    if (active) {
      const value = parseBoolean(active);
      if (value === undefined) fail(headerOf("active"), "invalid_active", "Use true or false");
      else product.active = value;
    }

    for (const { index, key } of columns.extra) {
      const value = (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) fail(key, "too_long", `At most ${MAX_TEXT} characters`);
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
    a.active === b.active &&
    ka.length === Object.keys(b.attributes).length &&
    ka.every((k) => a.attributes[k] === b.attributes[k])
  );
}
