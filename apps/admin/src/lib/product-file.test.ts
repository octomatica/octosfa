// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import {
  LIST_TEMPLATE_COLUMNS,
  LIST_TEMPLATES,
  PRODUCT_TEMPLATE,
  PRODUCT_TEMPLATE_COLUMNS,
} from "./product-file";

const schemas = parse(
  readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
).components.schemas;

/** Lines of a template without the BOM; every line has as many cells as the header. */
function lines(csv: string, columns: readonly string[]): string[] {
  expect(csv.startsWith("﻿")).toBe(true);
  const result = csv.slice(1).trimEnd().split("\r\n");
  expect(result[0]).toBe(columns.join(","));
  for (const line of result.slice(1)) expect(line.split(",")).toHaveLength(columns.length);
  return result;
}

describe("SKU template", () => {
  test("UTF-8 BOM, the columns, two example rows", () => {
    expect(lines(PRODUCT_TEMPLATE.csv(), PRODUCT_TEMPLATE_COLUMNS)).toHaveLength(3);
    expect(PRODUCT_TEMPLATE.fileName).toBe("products-template.csv");
  });

  test("the known columns are the ones the API lists in admin.yaml", () => {
    const description: string = schemas.ImportProductsRequestInput.description;
    const known = /Known columns[^:]*: ([^.]+)\./.exec(description)?.[1]?.split(", ");
    expect(PRODUCT_TEMPLATE_COLUMNS.filter((c) => c !== "Volume")).toEqual(known);
  });
});

describe("list templates", () => {
  const description: string = schemas.ImportProductListRequestInput.description;

  test.each([
    ["static", "static-list-template.csv"],
    ["matrix", "matrix-template.csv"],
  ] as const)("%s: the columns and two example rows", (kind, fileName) => {
    expect(lines(LIST_TEMPLATES[kind].csv(), LIST_TEMPLATE_COLUMNS[kind])).toHaveLength(3);
    expect(LIST_TEMPLATES[kind].fileName).toBe(fileName);
  });

  test("a static list: the column of admin.yaml", () => {
    const column = /A static list: the column (\w+)\./.exec(description)?.[1];
    expect(LIST_TEMPLATE_COLUMNS.static).toEqual([column]);
  });

  test("a matrix: the known columns and outlet attributes of admin.yaml", () => {
    const [, known, attributes] =
      /A matrix: ([^—]+) and outlet attributes — ([^;]+) and the extra/.exec(description) ?? [];
    const columns = [...(known?.split(", ") ?? []), ...(attributes?.split(", ") ?? [])];
    expect(columns).toEqual(expect.arrayContaining([...LIST_TEMPLATE_COLUMNS.matrix]));
    expect(known?.split(", ")).toEqual(["outlet_code", "product_code"]);
  });
});
