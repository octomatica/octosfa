// Meaning of the columns of the directory files of field orders (task O.4, RFC-7 «Справочники:
// загрузка», ADR-0130 п. 2). Pure: codes of SKU, outlets and other directories are resolved against
// the project later (import.ts). Headers match ignoring case and spaces; unknown columns are
// ignored, a column twice is an error of the whole file.
import { messages } from "../../i18n/index.ts";
import {
  FileError,
  MAX_TEXT,
  normaliseHeader,
  parseBoolean,
  type Table,
} from "../catalog/index.ts";

/** The directories a file can load; the path segment of the import route. */
export const ORDER_DIRECTORIES = [
  "product-groups",
  "product-group-members",
  "price-lists",
  "prices",
  "warehouses",
  "stock",
  "counterparties",
  "contracts",
  "contract-price-rules",
  "promos",
  "promo-outlets",
  "closed-days",
] as const;

export type OrderDirectory = (typeof ORDER_DIRECTORIES)[number];

/** Codes of row errors; the admin shows them with the row number. */
export const ORDER_ROW_ERROR_CODES = [
  "required",
  "duplicate_code",
  "too_long",
  "invalid_active",
  "invalid_number",
  "invalid_date",
  "invalid_dates",
  "product_or_group",
  "unknown_product",
  "unknown_outlet",
  "unknown_group",
  "unknown_price_list",
  "unknown_warehouse",
  "unknown_counterparty",
  "unknown_contract",
  "unknown_promo",
  "group_cycle",
  "outlet_changed",
] as const;

export type OrderRowErrorCode = (typeof ORDER_ROW_ERROR_CODES)[number];

export interface OrderRowError {
  row: number;
  /** Header of the column as written in the file; absent for an error of the whole row. */
  column?: string;
  code: OrderRowErrorCode;
  message: string;
}

type CellKind = "code" | "text" | "price" | "quantity" | "integer" | "date" | "active";

interface Column {
  name: string;
  kind: CellKind;
  required?: true;
}

const col = (name: string, kind: CellKind, required?: true): Column =>
  required ? { name, kind, required } : { name, kind };

const code = (name: string) => col(name, "code", true);
const ACTIVE = col("active", "active");
const ENTITY = [code("external_code"), col("name", "text", true)];

/**
 * Columns of every directory in the order of its file template (ADR-0130 п. 2) and the columns
 * that identify a row: two rows of one file with the same key are an error of the later one.
 */
export const DIRECTORY_COLUMNS: Record<OrderDirectory, { columns: Column[]; key: string[] }> = {
  "product-groups": {
    columns: [...ENTITY, col("parent_code", "code"), col("sort_index", "integer"), ACTIVE],
    key: ["external_code"],
  },
  "product-group-members": {
    columns: [code("group_code"), code("product_code"), ACTIVE],
    key: ["group_code", "product_code"],
  },
  "price-lists": { columns: [...ENTITY, ACTIVE], key: ["external_code"] },
  prices: {
    columns: [code("price_list_code"), code("product_code"), col("price", "price", true)],
    key: ["price_list_code", "product_code"],
  },
  warehouses: { columns: [...ENTITY, ACTIVE], key: ["external_code"] },
  stock: {
    columns: [code("warehouse_code"), code("product_code"), col("quantity", "quantity", true)],
    key: ["warehouse_code", "product_code"],
  },
  counterparties: { columns: [...ENTITY, ACTIVE], key: ["external_code"] },
  contracts: {
    columns: [
      ...ENTITY,
      code("outlet_code"),
      code("counterparty_code"),
      code("price_list_code"),
      col("warehouse_code", "code"),
      ACTIVE,
    ],
    key: ["external_code"],
  },
  "contract-price-rules": {
    columns: [
      code("contract_code"),
      col("product_code", "code"),
      col("group_code", "code"),
      code("price_list_code"),
      ACTIVE,
    ],
    key: ["contract_code", "product_code", "group_code"],
  },
  promos: {
    columns: [...ENTITY, col("starts_on", "date", true), col("ends_on", "date", true), ACTIVE],
    key: ["external_code"],
  },
  "promo-outlets": {
    columns: [code("promo_code"), code("outlet_code"), ACTIVE],
    key: ["promo_code", "outlet_code"],
  },
  "closed-days": {
    columns: [code("outlet_code"), col("date", "date", true), ACTIVE],
    key: ["outlet_code", "date"],
  },
};

/** Value of a cell: text, a decimal string, a whole number, a date or a boolean. */
export type CellValue = string | number | boolean;

/** A row that passed the checks of its own cells. */
export interface ParsedRow {
  row: number;
  /**
   * Values by column name. A column missing from the file is absent (keep the stored value); an
   * empty cell of an optional column is `null` (clear it).
   */
  values: Record<string, CellValue | null>;
}

export interface ParsedFile {
  /** Columns of the directory present in the file. */
  present: Set<string>;
  rows: ParsedRow[];
  /** Rows with an error in their own cells: skipped. */
  failed: ParsedRow[];
  errors: OrderRowError[];
}

/** Largest price: `numeric(18,4)`. */
const PRICE = /^(\d{1,14})(?:[.,](\d{1,4}))?$/;
const INT_MAX = 2_147_483_647;

/** A price cell as a decimal string with a dot; `undefined` — not a price. */
export function parsePrice(value: string): string | undefined {
  const m = PRICE.exec(value);
  if (!m) return undefined;
  const whole = m[1]?.replace(/^0+(?=\d)/, "") ?? "0";
  return m[2] ? `${whole}.${m[2]}` : whole;
}

function parseInteger(value: string, min: number): number | undefined {
  if (!/^[+-]?\d+$/.test(value)) return undefined;
  const n = Number(value);
  return n >= min && n <= INT_MAX ? n : undefined;
}

function isCalendarDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** A date cell: `YYYY-MM-DD` or `DD.MM.YYYY`; `undefined` — not a calendar date. */
export function parseDate(value: string): string | undefined {
  const dotted = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value);
  const iso = dotted
    ? `${dotted[3]}-${dotted[2]?.padStart(2, "0")}-${dotted[1]?.padStart(2, "0")}`
    : value;
  return isCalendarDate(iso) ? iso : undefined;
}

function columnsOf(directory: OrderDirectory, header: string[]): Map<string, number> {
  const known = new Map(DIRECTORY_COLUMNS[directory].columns.map((c) => [c.name, c]));
  const found = new Map<string, number>();
  header.forEach((raw, index) => {
    const name = normaliseHeader(raw);
    if (!known.has(name)) return;
    if (found.has(name)) throw new FileError(messages().file.columnTwice(raw.trim()));
    found.set(name, index);
  });
  const missing = DIRECTORY_COLUMNS[directory].columns
    .filter((c) => c.required && !found.has(c.name))
    .map((c) => c.name);
  if (missing.length > 0) throw new FileError(messages().file.missingColumns(missing));
  return found;
}

/**
 * Rows of a directory file and the errors of their own cells: required values, formats, a key
 * repeated in the file. Throws `FileError` if the header does not allow reading any row.
 */
export function parseDirectory(directory: OrderDirectory, table: Table): ParsedFile {
  const spec = DIRECTORY_COLUMNS[directory];
  const indexes = columnsOf(directory, table.header);
  const header = (name: string) => table.header[indexes.get(name) ?? -1]?.trim() ?? name;
  const m = messages();
  const rows: ParsedRow[] = [];
  const failed: ParsedRow[] = [];
  const errors: OrderRowError[] = [];
  const keys = new Map<string, number>();

  for (const { row, cells } of table.rows) {
    const rowErrors: OrderRowError[] = [];
    const fail = (column: string, code: OrderRowErrorCode, message: string) =>
      rowErrors.push({ row, column: header(column), code, message });
    const values: ParsedRow["values"] = {};

    for (const column of spec.columns) {
      const index = indexes.get(column.name);
      if (index === undefined) continue;
      const raw = (cells[index] ?? "").trim();
      if (raw === "") {
        if (column.required) {
          const message =
            column.name === "external_code"
              ? m.orders.codeRequired
              : column.name === "name"
                ? m.orders.nameRequired
                : m.orders.valueRequired;
          fail(column.name, "required", message);
        } else if (column.kind !== "active") values[column.name] = null;
        continue;
      }
      if (raw.length > MAX_TEXT) {
        fail(column.name, "too_long", m.file.tooLong(MAX_TEXT));
        continue;
      }
      const value = parseCell(column.kind, raw);
      if (value === undefined) {
        const [code, message] = invalid(column.kind);
        fail(column.name, code, message);
      } else values[column.name] = value;
    }

    if (directory === "promos") {
      const { starts_on: from, ends_on: to } = values;
      if (typeof from === "string" && typeof to === "string" && to < from) {
        fail("ends_on", "invalid_dates", m.orders.endsBeforeStart);
      }
    }
    if (directory === "contract-price-rules") {
      const product = values.product_code ?? null;
      const group = values.group_code ?? null;
      if ((product === null) === (group === null)) {
        rowErrors.push({ row, code: "product_or_group", message: m.orders.productOrGroup });
      }
    }

    if (rowErrors.length === 0) {
      const key = JSON.stringify(spec.key.map((k) => values[k] ?? null));
      const first = keys.get(key);
      if (first !== undefined) {
        const column = spec.key.find((k) => values[k] != null) ?? spec.key[0] ?? "";
        fail(column, "duplicate_code", m.orders.sameKeyInRow(first));
      } else keys.set(key, row);
    }

    if (rowErrors.length > 0) {
      errors.push(...rowErrors);
      failed.push({ row, values });
    } else rows.push({ row, values });
  }
  return { present: new Set(indexes.keys()), rows, failed, errors };
}

function parseCell(kind: CellKind, raw: string): CellValue | undefined {
  switch (kind) {
    case "code":
    case "text":
      return raw;
    case "price":
      return parsePrice(raw);
    case "quantity":
      return parseInteger(raw, 0);
    case "integer":
      return parseInteger(raw, -INT_MAX);
    case "date":
      return parseDate(raw);
    case "active":
      return parseBoolean(raw);
  }
}

function invalid(kind: CellKind): [OrderRowErrorCode, string] {
  const m = messages();
  switch (kind) {
    case "price":
      return ["invalid_number", m.orders.notPrice];
    case "quantity":
      return ["invalid_number", m.orders.notQuantity];
    case "integer":
      return ["invalid_number", m.orders.notInteger];
    case "date":
      return ["invalid_date", m.orders.notDate];
    default:
      return ["invalid_active", m.file.trueOrFalse];
  }
}
