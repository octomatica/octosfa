// SKU file (task 2.5, ADR-0030 п. 1): known columns, attributes, row errors, what a row changes.
import { describe, expect, test } from "vitest";
import {
  canonicalDecimal,
  mergeProduct,
  type ProductValues,
  productRows,
  sameProduct,
  VAT_RATE,
} from "./product-rows.ts";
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
    weightKg: "0.500",
    vatRate: "20.00",
    attributes: { volume: "500", pack: "6" },
    active: true,
  };

  test("a new SKU: absent columns are empty, active by default", () => {
    expect(
      mergeProduct(undefined, { row: 2, externalCode: "A", name: "a", attributes: {} }),
    ).toEqual({
      name: "a",
      brand: null,
      category: null,
      weightKg: "0",
      vatRate: null,
      attributes: {},
      active: true,
    });
  });

  test("absent column keeps, empty cell clears, attributes merge", () => {
    const merged = mergeProduct(stored, {
      row: 2,
      externalCode: "A",
      name: "Cola Zero",
      category: null,
      vatRate: null,
      active: false,
      attributes: { volume: null, sugar: "0" },
    });
    expect(merged).toEqual({
      name: "Cola Zero",
      brand: "Fizz",
      category: null,
      weightKg: "0.500",
      vatRate: null,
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

  test("weight and VAT compare as numbers: the stored «0.500» is the cell «0.5»", () => {
    const merged = mergeProduct(stored, {
      row: 2,
      externalCode: "A",
      name: "Cola",
      weightKg: "0.5",
      vatRate: "20",
      attributes: {},
    });
    expect(sameProduct(stored, merged)).toBe(true);
    expect(sameProduct(stored, { ...stored, weightKg: "0.501" })).toBe(false);
    expect(sameProduct(stored, { ...stored, vatRate: null })).toBe(false);
    expect(sameProduct({ ...stored, vatRate: null }, { ...stored, vatRate: null })).toBe(true);
    expect(sameProduct({ ...stored, vatRate: null }, stored)).toBe(false);
  });
});

describe("weight_kg and vat_rate", () => {
  test("decimals with a dot or a comma, without leading and trailing zeros; empty cells", () => {
    const parsed = productRows(
      table(
        ["external_code", "name", "Weight KG", "vat_rate"],
        ["A", "a", "0,250", "20"],
        ["B", "b", "012.5", "9.50"],
        ["C", "c", "", ""],
        ["D", "d", "999999999.999", "99.99"],
      ),
    );
    expect(parsed.errors).toEqual([]);
    expect(parsed.products.map((p) => [p.externalCode, p.weightKg, p.vatRate])).toEqual([
      ["A", "0.25", "20"],
      ["B", "12.5", "9.5"],
      ["C", "0", null],
      ["D", "999999999.999", "99.99"],
    ]);
  });

  test("not a number, negative, too many decimals or digits, VAT of 100: invalid_number", () => {
    const parsed = productRows(
      table(
        ["external_code", "name", "weight_kg", "VAT rate"],
        ["A", "a", "heavy", ""],
        ["B", "b", "-1", ""],
        ["C", "c", "0.0001", ""],
        ["D", "d", "1000000000", ""],
        ["E", "e", "", "100"],
        ["F", "f", "", "20.001"],
        ["G", "g", "", "-5"],
        ["H", "h", "1", "20"],
      ),
    );
    expect(parsed.products.map((p) => p.externalCode)).toEqual(["H"]);
    expect(parsed.errors.map((e) => [e.row, e.column, e.code])).toEqual([
      [2, "weight_kg", "invalid_number"],
      [3, "weight_kg", "invalid_number"],
      [4, "weight_kg", "invalid_number"],
      [5, "weight_kg", "invalid_number"],
      [6, "VAT rate", "invalid_number"],
      [7, "VAT rate", "invalid_number"],
      [8, "VAT rate", "invalid_number"],
    ]);
    expect(parsed.errors[0]?.message).toBe(
      "A weight in kg: a number from 0, at most 3 decimal places",
    );
  });
});

describe("canonicalDecimal", () => {
  test("drops leading and trailing zeros", () => {
    expect(["0", "0.000", "1.500", "007", "10.10", "100"].map(canonicalDecimal)).toEqual([
      "0",
      "0",
      "1.5",
      "7",
      "10.1",
      "100",
    ]);
  });
});

describe("VAT_RATE: one rule for the SKU file and the rate of the project (ADR-0134 п. 1)", () => {
  test.each(["0", "0.5", "7,5", "22", "99.99", "00"])("%s is a rate", (rate) => {
    expect(VAT_RATE.test(rate)).toBe(true);
  });
  test.each(["100", "-1", "99.999", "7.", ".5", "", "abc", "1 0"])("%j is not", (rate) => {
    expect(VAT_RATE.test(rate)).toBe(false);
  });
});
