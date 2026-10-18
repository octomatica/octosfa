// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import { fileBase64, fileFormat, TEMPLATE_COLUMNS, templateCsv } from "./outlet-file";

describe("template", () => {
  test("UTF-8 BOM, the columns, two example rows of as many cells", () => {
    const csv = templateCsv();
    expect(csv.startsWith("﻿")).toBe(true);
    const lines = csv.slice(1).trimEnd().split("\r\n");
    expect(lines[0]).toBe(TEMPLATE_COLUMNS.join(","));
    expect(lines).toHaveLength(3);
    for (const line of lines.slice(1)) {
      expect(line.split(",")).toHaveLength(TEMPLATE_COLUMNS.length);
    }
  });

  test("the known columns are the ones the API lists in admin.yaml", () => {
    const doc = parse(
      readFileSync(new URL("../../../../contracts/openapi/admin.yaml", import.meta.url), "utf8"),
    );
    const description: string = doc.components.schemas.ImportOutletsRequestInput.description;
    const known = /Known columns[^:]*: ([^.]+)\./.exec(description)?.[1]?.split(", ");
    expect(TEMPLATE_COLUMNS.filter((c) => c !== "Format")).toEqual(known);
  });
});

describe("fileFormat", () => {
  test.each([
    ["outlets.csv", "csv"],
    ["Outlets.XLSX", "xlsx"],
    ["outlets.xls", undefined],
    ["outlets", undefined],
  ])("%s → %s", (name, format) => {
    expect(fileFormat(name)).toBe(format);
  });
});

test("fileBase64: bytes of any size, including non-ASCII", async () => {
  const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
  const base64 = await fileBase64(new Blob([bytes]));
  expect(Buffer.from(base64, "base64")).toEqual(Buffer.from(bytes));
});
