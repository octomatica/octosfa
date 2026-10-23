// Meaning of the columns of a SKU list file (task 2.5, ADR-0030 п. 3–4): the SKU of a `static`
// list, or the rules of a `matrix` list. Pure: the codes of the project and the outlet attributes
// are passed in by service.ts.
import { STANDARD_OUTLET_ATTRIBUTES } from "@sfa/config";
import { messages } from "../../i18n/index.ts";
import { MAX_TEXT, normaliseHeader, type RowError } from "./rows.ts";
import { FileError, type Table } from "./table.ts";

/** Columns of the file of a `static` list; other columns are not read. */
export const STATIC_LIST_COLUMNS = ["product_code"] as const;

/** Known columns of a matrix file; every other column is an outlet attribute (ADR-0026 п. 1). */
export const MATRIX_COLUMNS = ["outlet_code", "product_code"] as const;

/** What the file refers to, by code: ids of the project. */
export interface Codes {
  products: ReadonlyMap<string, string>;
  outlets: ReadonlyMap<string, string>;
}

export interface StaticListRows {
  /** Ids of the SKU of the list, in file order, without repeats. */
  productIds: string[];
  /** Rows that were read without errors. */
  accepted: number;
  errors: RowError[];
}

/** One rule of the matrix: a concrete outlet, or equality on outlet fields (`{}` — every outlet). */
export interface MatrixRule {
  productId: string;
  outletId: string | null;
  outletMatch: Record<string, string>;
}

export interface MatrixRows {
  rules: MatrixRule[];
  accepted: number;
  errors: RowError[];
}

function columnIndex(header: string[], column: string, required: boolean): number | undefined {
  const index = header.findIndex((h) => normaliseHeader(h) === column);
  if (index === -1) {
    if (required) throw new FileError(messages().file.missingColumns([column]));
    return undefined;
  }
  const again = header.findIndex((h, i) => i > index && normaliseHeader(h) === column);
  if (again !== -1) {
    throw new FileError(messages().file.columnTwice(header[again]?.trim() ?? ""));
  }
  return index;
}

/** SKU of a `static` list (ADR-0030 п. 3): one `product_code` column. */
export function staticListRows(table: Table, codes: Pick<Codes, "products">): StaticListRows {
  const index = columnIndex(table.header, "product_code", true) as number;
  const column = table.header[index]?.trim() ?? "product_code";
  const productIds: string[] = [];
  const errors: RowError[] = [];
  const seen = new Map<string, number>();
  for (const { row, cells } of table.rows) {
    const code = (cells[index] ?? "").trim();
    if (code === "") {
      errors.push({ row, column, code: "required", message: messages().catalog.skuCodeRequired });
      continue;
    }
    const first = seen.get(code);
    if (first !== undefined) {
      errors.push({
        row,
        column,
        code: "duplicate_code",
        message: messages().file.sameCodeInRow(first),
      });
      continue;
    }
    seen.set(code, row);
    const id = codes.products.get(code);
    if (id === undefined) {
      errors.push({
        row,
        column,
        code: "unknown_product",
        message: messages().catalog.noSkuWithCode,
      });
      continue;
    }
    productIds.push(id);
  }
  return { productIds, accepted: productIds.length, errors };
}

/**
 * Rules of a `matrix` list (ADR-0030 п. 4). `outletAttributes` — keys of the active extra
 * attributes of the outlets of the project; with the standard fields they are the columns a rule
 * may compare. A filled cell of any other column is an error of its row.
 */
export function matrixRows(
  table: Table,
  codes: Codes,
  outletAttributes: ReadonlySet<string>,
): MatrixRows {
  const productIndex = columnIndex(table.header, "product_code", true) as number;
  const outletIndex = columnIndex(table.header, "outlet_code", false);
  const headerAt = (i: number) => table.header[i]?.trim() ?? "";
  const standard = new Map<string, string>(STANDARD_OUTLET_ATTRIBUTES.map((a) => [a, a]));
  // Attribute columns: the key a rule compares, or `undefined` for a column that is not an
  // attribute of the outlets of the project.
  const attributeColumns: { index: number; header: string; key: string | undefined }[] = [];
  const seen = new Set<string>();
  table.header.forEach((raw, index) => {
    const header = raw.trim();
    if (header === "" || index === productIndex || index === outletIndex) return;
    const key = standard.get(normaliseHeader(header)) ?? header;
    if (seen.has(key)) throw new FileError(messages().file.columnTwice(header));
    seen.add(key);
    attributeColumns.push({
      index,
      header,
      key: standard.has(key) || outletAttributes.has(key) ? key : undefined,
    });
  });

  const rules: MatrixRule[] = [];
  const errors: RowError[] = [];
  for (const { row, cells } of table.rows) {
    const rowErrors: RowError[] = [];
    const cell = (i: number) => (cells[i] ?? "").trim();

    const productCode = cell(productIndex);
    let productId: string | undefined;
    if (productCode === "") {
      rowErrors.push({
        row,
        column: headerAt(productIndex),
        code: "required",
        message: messages().catalog.skuCodeRequired,
      });
    } else {
      productId = codes.products.get(productCode);
      if (productId === undefined) {
        rowErrors.push({
          row,
          column: headerAt(productIndex),
          code: "unknown_product",
          message: messages().catalog.noSkuWithCode,
        });
      }
    }

    let outletId: string | null = null;
    const outletCode = outletIndex === undefined ? "" : cell(outletIndex);
    if (outletIndex !== undefined && outletCode !== "") {
      outletId = codes.outlets.get(outletCode) ?? null;
      if (outletId === null) {
        rowErrors.push({
          row,
          column: headerAt(outletIndex),
          code: "unknown_outlet",
          message: messages().catalog.noOutletWithCode,
        });
      }
    }

    const outletMatch: Record<string, string> = {};
    for (const { index, header, key } of attributeColumns) {
      const value = cell(index);
      if (value === "") continue; // any value
      if (key === undefined) {
        rowErrors.push({
          row,
          column: header,
          code: "unknown_attribute",
          message: messages().catalog.notOutletAttribute,
        });
      } else if (value.length > MAX_TEXT) {
        rowErrors.push({
          row,
          column: header,
          code: "too_long",
          message: messages().file.tooLong(MAX_TEXT),
        });
      } else outletMatch[key] = value;
    }
    if (outletIndex !== undefined && outletCode !== "" && Object.keys(outletMatch).length > 0) {
      rowErrors.push({
        row,
        column: headerAt(outletIndex),
        code: "outlet_with_attributes",
        message: messages().catalog.outletOrAttributes,
      });
    }

    if (rowErrors.length > 0 || productId === undefined) errors.push(...rowErrors);
    else rules.push({ productId, outletId, outletMatch });
  }
  return { rules: dedupe(rules), accepted: rules.length, errors };
}

/** The same rule twice adds nothing to the assortment. */
function dedupe(rules: MatrixRule[]): MatrixRule[] {
  const seen = new Set<string>();
  return rules.filter((r) => {
    const key = JSON.stringify([
      r.productId,
      r.outletId,
      Object.entries(r.outletMatch).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
