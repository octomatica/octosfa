// Reading CSV and XLSX into rows of strings (task 1.5): no database.
import ExcelJS from "exceljs";
import { describe, expect, test } from "vitest";
import { FileError, MAX_ROWS, readCsv, readTable } from "./table.ts";

const csv = (text: string) => Buffer.from(text, "utf8");

async function xlsx(rows: ExcelJS.CellValue[][]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Outlets");
  for (const row of rows) sheet.addRow(row);
  workbook.addWorksheet("Ignored").addRow(["not", "read"]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

describe("CSV", () => {
  test("header and rows, numbered as in the file; codes stay strings", async () => {
    const table = await readTable("csv", csv("external_code,name\n00123,Shop A\n7,Shop B\n"));
    expect(table).toEqual({
      header: ["external_code", "name"],
      rows: [
        { row: 2, cells: ["00123", "Shop A"] },
        { row: 3, cells: ["7", "Shop B"] },
      ],
    });
  });

  test("delimiter `;` (Excel with a comma locale), BOM, CRLF, decimal commas kept as text", async () => {
    const table = await readTable(
      "csv",
      csv("﻿external_code;name;latitude\r\nA1;Shop, Main st;52,23\r\n"),
    );
    expect(table.header).toEqual(["external_code", "name", "latitude"]);
    expect(table.rows).toEqual([{ row: 2, cells: ["A1", "Shop, Main st", "52,23"] }]);
  });

  test("tab-delimited", () => {
    expect(readCsv(csv("a\tb\n1\t2"))).toEqual([
      { row: 1, cells: ["a", "b"] },
      { row: 2, cells: ["1", "2"] },
    ]);
  });

  test("quotes: delimiters, doubled quotes and line breaks inside; row numbers follow lines", () => {
    const lines = readCsv(csv('code,name\n"A,1","Shop ""Best""\nsecond line"\nB2,Plain\n'));
    expect(lines).toEqual([
      { row: 1, cells: ["code", "name"] },
      { row: 2, cells: ["A,1", 'Shop "Best"\nsecond line'] },
      { row: 4, cells: ["B2", "Plain"] },
    ]);
  });

  test("empty lines are skipped, numbering is kept", async () => {
    const table = await readTable("csv", csv("\ncode,name\n\n,\nA,Shop"));
    expect(table.header).toEqual(["code", "name"]);
    expect(table.rows).toEqual([{ row: 5, cells: ["A", "Shop"] }]);
  });

  test("a quote that never closes", () => {
    expect(() => readCsv(csv('code,name\nA,"Shop\n'))).toThrow(
      new FileError("Row 2: a quote is opened and never closed"),
    );
  });

  test("not UTF-8", async () => {
    // «Магазин» in Windows-1251.
    const cp1251 = Buffer.from([0xcc, 0xe0, 0xe3, 0xe0, 0xe7, 0xe8, 0xed]);
    await expect(readTable("csv", Buffer.concat([csv("code,name\nA,"), cp1251]))).rejects.toThrow(
      /not in UTF-8/,
    );
  });

  test("empty file", async () => {
    await expect(readTable("csv", csv(""))).rejects.toThrow(/empty/);
    await expect(readTable("csv", csv("\n,,\n"))).rejects.toThrow(/empty/);
  });

  test(`at most ${MAX_ROWS} rows`, async () => {
    const body = "A,Shop\n".repeat(MAX_ROWS);
    await expect(readTable("csv", csv(`code,name\n${body}`))).resolves.toHaveProperty(
      "rows.length",
      MAX_ROWS,
    );
    await expect(readTable("csv", csv(`code,name\n${body}A,Shop`))).rejects.toThrow(
      /Too many rows/,
    );
  });
});

describe("XLSX", () => {
  test("first worksheet: numbers, formulas, rich text, dates, empty cells", async () => {
    const content = await xlsx([
      ["external_code", "name", "latitude", "opened", "note"],
      [123, { richText: [{ text: "Shop " }, { text: "A" }] }, 52.229676, new Date("2026-01-02")],
      ["B-2", { formula: "1+1", result: 2 }, null, null, { text: "link", hyperlink: "https://x" }],
      [],
      [null, null, null, null, "only note"],
    ]);
    const table = await readTable("xlsx", content);
    expect(table.header).toEqual(["external_code", "name", "latitude", "opened", "note"]);
    expect(table.rows).toEqual([
      { row: 2, cells: ["123", "Shop A", "52.229676", "2026-01-02"] },
      { row: 3, cells: ["B-2", "2", "", "", "link"] },
      { row: 5, cells: ["", "", "", "", "only note"] },
    ]);
  });

  test("booleans and error cells", async () => {
    const content = await xlsx([
      ["code", "active", "x"],
      ["A", false, { error: "#N/A" }],
    ]);
    const table = await readTable("xlsx", content);
    expect(table.rows).toEqual([{ row: 2, cells: ["A", "false", ""] }]);
  });

  test("not a workbook", async () => {
    await expect(readTable("xlsx", csv("code,name\nA,B"))).rejects.toThrow(
      new FileError("The file is not a valid XLSX workbook"),
    );
  });

  test("a workbook without data", async () => {
    await expect(readTable("xlsx", await xlsx([]))).rejects.toThrow(/empty/);
  });
});
