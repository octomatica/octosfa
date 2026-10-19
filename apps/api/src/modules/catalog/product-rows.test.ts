// SKU file (task 2.5, ADR-0030 п. 1): known columns, attributes, row errors, what a row changes.
import { describe, expect, test } from "vitest";
import { mergeProduct, type ProductValues, productRows, sameProduct } from "./product-rows.ts";
import { MAX_TEXT } from "./rows.ts";
import { FileError, type Table } from "./table.ts";

const table = (header: string[], ...rows: string[][]): Table => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe("productRows", () => {
  test("known columns ignoring case and spaces; other columns are attributes", () => {
    const parsed = productRows(
      table(
        [" External Code ", "NAME", "Brand", "category", "Active", "Volume ml", ""],
        ["SKU-1", "Cola 0.5", "Fizz", "Drinks", "yes", "500", "ignored"],
        ["SKU-2", "Chips", "", "", "", "", ""],
      ),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.attributes).toEqual([{ key: "Volume ml", name: "Volume ml" }]);
    expect(parsed.products).toEqual([
      {
        row: 2,
        externalCode: "SKU-1",
        name: "Cola 0.5",
        brand: "Fizz",
        category: "Drinks",
        active: true,
        attributes: { "Volume ml": "500" },
      },
      {
        row: 3,
        externalCode: "SKU-2",
        name: "Chips",
        brand: null,
        category: null,
        attributes: { "Volume ml": null },
      },
    ]);
  });

  test("a column missing from the file is not in the input: the stored value stays", () => {
    const [product] = productRows(table(["external_code", "name"], ["A", "a"])).products;
    expect(product).toEqual({ row: 2, externalCode: "A", name: "a", attributes: {} });
    expect(product && "brand" in product).toBe(false);
  });

  test("rows with errors are skipped with the row number and column; the rest stay", () => {
    const parsed = productRows(
      table(
        ["external_code", "Name", "active", "Size"],
        ["", "No code", "", ""],
        ["B", "", "", ""],
        ["C", "c", "maybe", ""],
        ["D", "d", "", "x".repeat(MAX_TEXT + 1)],
        ["E", "e", "no", ""],
        ["E", "e again", "", ""],
      ),
    );
    expect(parsed.products.map((p) => [p.externalCode, p.active])).toEqual([["E", false]]);
    expect(parsed.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "external_code", "required"],
      [3, "Name", "required"],
      [4, "active", "invalid_active"],
      [5, "Size", "too_long"],
      [7, "external_code", "duplicate_code"],
    ]);
    expect(parsed.errors.at(-1)?.message).toBe("The same code is already in row 6");
  });

  test("a header that allows reading no row: FileError", () => {
    expect(() => productRows(table(["code", "name"]))).toThrow(
      new FileError("Required columns are missing: external_code"),
    );
    expect(() => productRows(table(["external_code", "name", "Name"]))).toThrow(FileError);
    expect(() => productRows(table(["external_code", "name", "x", "x"]))).toThrow(
      "Column «x» appears twice in the first row",
    );
    expect(() => productRows(table(["external_code", "name", "x".repeat(MAX_TEXT + 1)]))).toThrow(
      "A column name is too long",
    );
  });
});

describe("mergeProduct and sameProduct", () => {
  const stored: ProductValues = {
    name: "Cola",
    brand: "Fizz",
    category: "Drinks",
    attributes: { volume: "500", pack: "6" },
    active: true,
  };

  test("a new SKU: absent columns are empty, active by default", () => {
    expect(
      mergeProduct(undefined, { row: 2, externalCode: "A", name: "a", attributes: {} }),
    ).toEqual({ name: "a", brand: null, category: null, attributes: {}, active: true });
  });

  test("absent column keeps, empty cell clears, attributes merge", () => {
    const merged = mergeProduct(stored, {
      row: 2,
      externalCode: "A",
      name: "Cola Zero",
      category: null,
      active: false,
      attributes: { volume: null, sugar: "0" },
    });
    expect(merged).toEqual({
      name: "Cola Zero",
      brand: "Fizz",
      category: null,
      attributes: { pack: "6", sugar: "0" },
      active: false,
    });
    expect(sameProduct(stored, merged)).toBe(false);
  });

  test("the same values in another attribute order are the same SKU", () => {
    const again = { ...stored, attributes: { pack: "6", volume: "500" } };
    expect(sameProduct(stored, again)).toBe(true);
    expect(sameProduct(stored, { ...stored, attributes: { pack: "6" } })).toBe(false);
    expect(sameProduct(stored, { ...stored, brand: null })).toBe(false);
  });
});
