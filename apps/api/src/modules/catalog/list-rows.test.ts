// Files of SKU lists (task 2.5, ADR-0028 п. 3–4): a static list and the rules of a matrix, with the
// row errors of S2-I1; what a new static file changes in the stored items.
import { describe, expect, test } from "vitest";
import { matrixRows, staticListRows } from "./list-rows.ts";
import { diffItems } from "./product-repository.ts";
import { MAX_TEXT } from "./rows.ts";
import { FileError, type Table } from "./table.ts";

const table = (header: string[], ...rows: string[][]): Table => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

const products = new Map([
  ["SKU-1", "p1"],
  ["SKU-2", "p2"],
  ["SKU-3", "p3"],
]);
const outlets = new Map([
  ["OUT-1", "o1"],
  ["OUT-2", "o2"],
]);
const attributes = new Set(["format", "Size class"]);

describe("staticListRows", () => {
  test("ids in file order; other columns are not read", () => {
    const parsed = staticListRows(
      table(["Product Code", "name"], ["SKU-2", "x"], [" SKU-1 ", ""]),
      { products },
    );
    expect(parsed).toEqual({ productIds: ["p2", "p1"], accepted: 2, errors: [] });
  });

  test("empty, repeated and unknown codes are row errors", () => {
    const parsed = staticListRows(
      table(["product_code"], ["SKU-1"], [""], ["SKU-1"], ["NOPE"], ["SKU-3"]),
      { products },
    );
    expect(parsed.productIds).toEqual(["p1", "p3"]);
    expect(parsed.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [3, "product_code", "required"],
      [4, "product_code", "duplicate_code"],
      [5, "product_code", "unknown_product"],
    ]);
  });

  test("without the product_code column the file cannot be read", () => {
    expect(() => staticListRows(table(["code"], ["SKU-1"]), { products })).toThrow(
      new FileError("Required columns are missing: product_code"),
    );
    expect(() =>
      staticListRows(table(["product_code", "Product code"], ["SKU-1", "SKU-2"]), { products }),
    ).toThrow("Column «Product code» appears twice in the first row");
  });
});

describe("matrixRows", () => {
  test("rules by outlet attributes, by outlet code, and for every outlet (S2-3)", () => {
    const parsed = matrixRows(
      table(
        ["Chain", "format", "outlet_code", "product_code"],
        ["A", "super", "", "SKU-1"],
        ["A", "", "", "SKU-2"],
        ["", "", "OUT-1", "SKU-3"],
        ["", "", "", "SKU-3"],
      ),
      { products, outlets },
      attributes,
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.rules).toEqual([
      { productId: "p1", outletId: null, outletMatch: { chain: "A", format: "super" } },
      { productId: "p2", outletId: null, outletMatch: { chain: "A" } },
      { productId: "p3", outletId: "o1", outletMatch: {} },
      { productId: "p3", outletId: null, outletMatch: {} },
    ]);
  });

  test("S2-I1: unknown SKU, unknown outlet and a filled unknown column are row errors; the rest load", () => {
    const parsed = matrixRows(
      table(
        ["product_code", "outlet_code", "chain", "Size class", "colour"],
        ["SKU-1", "", "A", "big", ""],
        ["NOPE", "", "A", "", ""],
        ["SKU-2", "OUT-9", "", "", ""],
        ["SKU-2", "", "A", "", "red"],
        ["", "", "A", "", ""],
        ["SKU-3", "OUT-2", "A", "", ""],
        ["SKU-3", "", "x".repeat(MAX_TEXT + 1), "", ""],
      ),
      { products, outlets },
      attributes,
    );
    expect(parsed.rules).toEqual([
      { productId: "p1", outletId: null, outletMatch: { chain: "A", "Size class": "big" } },
    ]);
    expect(parsed.accepted).toBe(1);
    expect(parsed.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [3, "product_code", "unknown_product"],
      [4, "outlet_code", "unknown_outlet"],
      [5, "colour", "unknown_attribute"],
      [6, "product_code", "required"],
      [7, "outlet_code", "outlet_with_attributes"],
      [8, "chain", "too_long"],
    ]);
  });

  test("without an outlet_code column every rule goes by attributes; repeats are one rule", () => {
    const parsed = matrixRows(
      table(["product_code", "channel"], ["SKU-1", "super"], ["SKU-1", "super"]),
      { products, outlets },
      attributes,
    );
    expect(parsed.rules).toEqual([
      { productId: "p1", outletId: null, outletMatch: { channel: "super" } },
    ]);
  });

  test("a header that allows reading no row: FileError", () => {
    expect(() => matrixRows(table(["chain"], ["A"]), { products, outlets }, attributes)).toThrow(
      "Required columns are missing: product_code",
    );
    expect(() =>
      matrixRows(table(["product_code", "Chain", "chain"]), { products, outlets }, attributes),
    ).toThrow("Column «chain» appears twice in the first row");
  });
});

describe("diffItems", () => {
  test("new SKU are inserted, inactive ones switched on, missing ones switched off", () => {
    const stored = [
      { productId: "p1", active: true },
      { productId: "p2", active: false },
      { productId: "p3", active: true },
      { productId: "p4", active: false },
    ];
    expect(diffItems(stored, ["p1", "p2", "p5"])).toEqual({
      insert: ["p5"],
      activate: ["p2"],
      deactivate: ["p3"],
    });
    expect(diffItems([], [])).toEqual({ insert: [], activate: [], deactivate: [] });
  });
});
