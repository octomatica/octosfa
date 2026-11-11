// Cells and headers of the directory files of orders (task O.4, ADR-0130 п. 2): pure, no database.
import { describe, expect, test } from "vitest";
import { FileError } from "../catalog/index.ts";
import { parseDate, parseDirectory, parsePrice } from "./rows.ts";

const table = (header: string[], ...rows: string[][]) => ({
  header,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe("cells", () => {
  test("a price: a decimal from 0 with a dot or a comma, at most 4 places", () => {
    expect(parsePrice("10")).toBe("10");
    expect(parsePrice("0010,50")).toBe("10.50");
    expect(parsePrice("0.0001")).toBe("0.0001");
    expect(parsePrice("99999999999999.9999")).toBe("99999999999999.9999");
    for (const bad of ["-1", "1.23456", "1 000", "1e3", "", "100000000000000"]) {
      expect(parsePrice(bad)).toBeUndefined();
    }
  });

  test("a date: YYYY-MM-DD or DD.MM.YYYY, only calendar dates", () => {
    expect(parseDate("2026-12-31")).toBe("2026-12-31");
    expect(parseDate("1.6.2026")).toBe("2026-06-01");
    expect(parseDate("2026-02-29")).toBeUndefined();
    expect(parseDate("31/12/2026")).toBeUndefined();
  });
});

describe("headers", () => {
  test("case and spaces are ignored, unknown columns too; a column twice is a file error", () => {
    const parsed = parseDirectory(
      "stock",
      table(["Warehouse Code", "PRODUCT_CODE", "quantity", "note"], ["W", "S", "2", "x"]),
    );
    expect(parsed.rows).toEqual([
      { row: 2, values: { warehouse_code: "W", product_code: "S", quantity: 2 } },
    ]);
    expect(() => parseDirectory("price-lists", table(["external_code", "name", "Name"]))).toThrow(
      FileError,
    );
  });

  test("an empty optional cell clears, an empty active keeps, a missing column is absent", () => {
    const parsed = parseDirectory(
      "product-groups",
      table(["external_code", "name", "parent_code", "active"], ["G", "Group", "", ""]),
    );
    expect(parsed.rows[0]?.values).toEqual({
      external_code: "G",
      name: "Group",
      parent_code: null,
    });
    expect(parsed.present.has("sort_index")).toBe(false);
  });

  test("a cell longer than 500 characters", () => {
    const parsed = parseDirectory(
      "warehouses",
      table(["external_code", "name"], ["W", "x".repeat(501)]),
    );
    expect(parsed.errors).toEqual([expect.objectContaining({ row: 2, code: "too_long" })]);
  });
});
