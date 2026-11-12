// Pieces of an export without a database or storage (ADR-0076): cells of the
// sheet «Data», the workbook read back with ExcelJS, names of photos and the archive read back.
import { PassThrough, Readable } from "node:stream";
import { buffer } from "node:stream/consumers";
import type { ExportColumn } from "@sfa/db";
import ExcelJS from "exceljs";
import { describe, expect, test } from "vitest";
import { readZip } from "../../test/zip.ts";
import {
  answerCell,
  cellOf,
  moneyFormat,
  TooManyRowsError,
  wallClock,
  writeExcel,
} from "./excel.ts";
import { exportKey } from "./job.ts";
import { namePart, photoNames, writeZip } from "./zip.ts";

describe("cells of the sheet «Data»", () => {
  const col = (type: string, extra: Partial<ExportColumn> = {}): ExportColumn => ({
    field: "f",
    label: "F",
    type,
    ...extra,
  });

  test("the value of «Answers» by the type of its row", () => {
    const value = col("answer", { currency: "EUR" });
    expect(answerCell(value, "3", "number")).toEqual({ value: 3, numFmt: "#,##0.##" });
    expect(answerCell(value, "4.50", "money")).toEqual({ value: 4.5, numFmt: '#,##0.00 "EUR"' });
    expect(answerCell(value, "false", "boolean")).toEqual({ value: false });
    expect(answerCell(value, "2026-10-10/2026-10-20", "daterange")).toEqual({
      value: "2026-10-10 – 2026-10-20",
    });
    expect(answerCell(value, "1", "photo")).toEqual({ value: "1 photo" });
    expect(answerCell(value, "Poster, Wobbler", "multiselect")).toEqual({
      value: "Poster, Wobbler",
    });
    expect(answerCell(value, null, "text")).toEqual({ value: null });
    expect(cellOf(value, "5", "number", "UTC")).toEqual({ value: 5, numFmt: "#,##0.##" });
  });

  test("numbers, money, percents, dates and times, names and labels", () => {
    expect(cellOf(col("integer"), 3, undefined, "UTC")).toEqual({ value: 3, numFmt: "#,##0" });
    expect(cellOf(col("order"), 1205, undefined, "UTC")).toEqual({ value: 1205, numFmt: "0" });
    expect(cellOf(col("money", { currency: "PLN" }), "12.50", undefined, "UTC")).toEqual({
      value: 12.5,
      numFmt: '#,##0.00 "PLN"',
    });
    expect(cellOf(col("percent"), "33.3", undefined, "UTC")).toEqual({
      value: 0.333,
      numFmt: "0.0%",
    });
    expect(cellOf(col("percent"), "n/a", undefined, "UTC").value).toBeNull();
    expect(cellOf(col("number"), "x", undefined, "UTC").value).toBeNull();
    expect(cellOf(col("seconds"), 90, undefined, "UTC").value).toBe(90);
    expect(cellOf(col("date"), "2026-10-14", undefined, "UTC")).toEqual({
      value: new Date("2026-10-14T00:00:00Z"),
      numFmt: "yyyy-mm-dd",
    });
    expect(cellOf(col("date"), "soon", undefined, "UTC")).toEqual({ value: "soon" });
    expect(cellOf(col("datetime"), "2026-10-14T07:05:00.000Z", undefined, "Europe/Warsaw")).toEqual(
      { value: new Date("2026-10-14T09:05:00Z"), numFmt: "yyyy-mm-dd hh:mm" },
    );
    expect(cellOf(col("datetime"), "never", undefined, "UTC")).toEqual({ value: "never" });
    expect(cellOf(col("user"), "id-1", "Anna", "UTC")).toEqual({ value: "Anna" });
    expect(cellOf(col("outlet"), "id-2", undefined, "UTC")).toEqual({ value: "id-2" });
    expect(cellOf(col("boolean"), true, undefined, "UTC")).toEqual({ value: true });
    expect(cellOf(col("visit_status"), "cancelled", undefined, "UTC")).toEqual({
      value: "Cancelled",
    });
    expect(
      cellOf(col("select", { options: { super: "Supermarket" } }), "super", undefined, "UTC"),
    ).toEqual({ value: "Supermarket" });
    expect(cellOf(col("text"), null, undefined, "UTC")).toEqual({ value: null });
    expect(moneyFormat(undefined)).toBe("#,##0.00");
    expect(moneyFormat('E"UR')).toBe('#,##0.00 "EUR"');
    expect(wallClock(new Date("2026-01-01T23:30:00Z"), "Europe/Warsaw")).toEqual(
      new Date("2026-01-02T00:30:00Z"),
    );
  });
});

const COLUMNS: ExportColumn[] = [
  { field: "sys.user", label: "Staff", type: "user" },
  { field: "sys.date", label: "Date", type: "date", grain: "day" },
  { field: "sys.visits", label: "Visits", type: "integer" },
  { field: "q.price", label: "Price", type: "money", currency: "PLN" },
];

function batches(rows: Record<string, unknown>[], size: number) {
  let at = 0;
  return async () => {
    const batch = rows.slice(at, at + size);
    at += size;
    return batch;
  };
}

describe("the workbook", () => {
  test("«Data» with typed cells and «Parameters» read back by ExcelJS", async () => {
    const out = new PassThrough();
    const file = buffer(out);
    const seen: number[] = [];
    const rows = await writeExcel(
      {
        sheets: [
          {
            name: "Plan and fact",
            columns: COLUMNS,
            labelled: [0],
            read: (write) =>
              write(
                batches(
                  [
                    { c0: "u1", l0: "Anna", c1: "2026-10-14", c2: 2, c3: "12.50" },
                    { c0: "u2", l0: "Boris", c1: "2026-10-15", c2: 0, c3: null },
                    { c0: "u3", l0: null, c1: "2026-10-15", c2: 1, c3: "7" },
                  ],
                  2,
                ),
              ),
          },
          {
            name: "Data 2",
            columns: [{ field: "n", label: "N", type: "integer" }],
            labelled: [],
            read: (write) => write(batches([{ c0: 1 }], 5)),
          },
        ],
        maxRows: 10,
        timezone: "Europe/Warsaw",
        parameters: [
          ["Report", "Prices"],
          ["Period", "2026-10-01 – 2026-10-15"],
        ],
        onRows: (n) => void seen.push(n),
      },
      out,
    );
    expect(rows).toBe(4);
    // Rows of all sheets so far, after each batch.
    expect(seen).toEqual([2, 3, 4]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await file) as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual([
      "Plan and fact",
      "Data 2",
      "Parameters",
    ]);
    expect(
      (workbook.getWorksheet("Data 2") as ExcelJS.Worksheet).getSheetValues().slice(1),
    ).toEqual([
      [undefined, "N"],
      [undefined, 1],
    ]);
    const data = workbook.getWorksheet("Plan and fact") as ExcelJS.Worksheet;
    expect(data.getRow(1).values).toEqual([undefined, "Staff", "Date", "Visits", "Price"]);
    const first = data.getRow(2);
    expect(first.getCell(1).value).toBe("Anna");
    expect(first.getCell(2).value).toEqual(new Date("2026-10-14T00:00:00Z"));
    expect(first.getCell(2).type).toBe(ExcelJS.ValueType.Date);
    expect(first.getCell(3).type).toBe(ExcelJS.ValueType.Number);
    expect(first.getCell(4).value).toBe(12.5);
    expect(first.getCell(4).numFmt).toBe('#,##0.00 "PLN"');
    expect(data.getRow(3).getCell(4).value).toBeNull();
    expect(data.getRow(4).getCell(1).value).toBe("u3");
    const params = workbook.getWorksheet("Parameters") as ExcelJS.Worksheet;
    expect(params.getSheetValues().slice(1)).toEqual([
      [undefined, "Report", "Prices"],
      [undefined, "Period", "2026-10-01 – 2026-10-15"],
      [undefined, "Rows", "4"],
    ]);
  });

  test("«Answers»: hidden columns are not written, values typed by their row (ADR-0087)", async () => {
    const out = new PassThrough();
    const file = buffer(out);
    const columns: ExportColumn[] = [
      { field: "sys.question", label: "Question", type: "question", options: { q: "Price?" } },
      { field: "answer.value", label: "Value", type: "answer", currency: "PLN" },
      { field: "answer.type", label: "Type", type: "text", hidden: true },
      { field: "answer.visit", label: "Visit", type: "text", hidden: true },
      { field: "sys.product", label: "SKU", type: "product" },
    ];
    const row = (value: string, type: string) => ({
      c0: "q",
      c1: value,
      c2: type,
      c3: "v1",
      c4: "p1",
      l4: "Cola",
    });
    await writeExcel(
      {
        sheets: [
          {
            name: "Answers",
            columns,
            labelled: [4],
            read: (write) =>
              write(
                batches(
                  [
                    row("12.50", "money"),
                    row("true", "boolean"),
                    row("2026-11-30", "date"),
                    row("2", "photo"),
                  ],
                  10,
                ),
              ),
          },
        ],
        maxRows: 10,
        timezone: "UTC",
        parameters: [],
      },
      out,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await file) as unknown as ExcelJS.Buffer);
    const data = workbook.getWorksheet("Answers") as ExcelJS.Worksheet;
    expect(data.getSheetValues().slice(1)).toEqual([
      [undefined, "Question", "Value", "SKU"],
      [undefined, "Price?", 12.5, "Cola"],
      [undefined, "Price?", true, "Cola"],
      [undefined, "Price?", new Date("2026-11-30T00:00:00Z"), "Cola"],
      [undefined, "Price?", "2 photos", "Cola"],
    ]);
    expect(data.getRow(2).getCell(2).numFmt).toBe('#,##0.00 "PLN"');
  });

  test("an export ordered in Russian: «Параметры» and the worker's own values (ADR-0094 п. 8)", async () => {
    const out = new PassThrough();
    const file = buffer(out);
    await writeExcel(
      {
        sheets: [
          {
            // The API named the sheet and its columns in the language of the request.
            name: "Данные",
            columns: [
              { field: "sys.visit_status", label: "Статус визита", type: "visit_status" },
              { field: "answer.value", label: "Значение", type: "answer" },
              { field: "answer.type", label: "Тип", type: "text", hidden: true },
            ],
            labelled: [],
            read: (write) =>
              write(
                batches(
                  [
                    { c0: "completed", c1: "1", c2: "photo" },
                    { c0: "cancelled", c1: "3", c2: "photo" },
                  ],
                  5,
                ),
              ),
          },
        ],
        maxRows: 10,
        timezone: "UTC",
        parameters: [["Отчёт", "Цены"]],
        locale: "ru",
      },
      out,
    );
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await file) as unknown as ExcelJS.Buffer);
    expect(workbook.worksheets.map((w) => w.name)).toEqual(["Данные", "Параметры"]);
    expect(
      (workbook.getWorksheet("Данные") as ExcelJS.Worksheet).getSheetValues().slice(1),
    ).toEqual([
      [undefined, "Статус визита", "Значение"],
      [undefined, "Завершён", "1 фото"],
      [undefined, "Отменён", "3 фото"],
    ]);
    expect(
      (workbook.getWorksheet("Параметры") as ExcelJS.Worksheet).getSheetValues().slice(1),
    ).toEqual([
      [undefined, "Отчёт", "Цены"],
      [undefined, "Строк", "2"],
    ]);
  });

  test("more rows than the limit — refused", async () => {
    const out = new PassThrough();
    void buffer(out).catch(() => {});
    await expect(
      writeExcel(
        {
          sheets: [
            {
              name: "Data",
              columns: COLUMNS,
              labelled: [],
              read: (write) => write(batches([{ c0: "a" }, { c0: "b" }, { c0: "c" }], 5)),
            },
          ],
          maxRows: 2,
          timezone: "UTC",
          parameters: [],
        },
        out,
      ),
    ).rejects.toBeInstanceOf(TooManyRowsError);
  });
});

describe("the archive of photos", () => {
  test("names `date_outlet_question_N.jpg`, numbered within the same three", () => {
    expect(
      photoNames([
        { visit_date: "2026-10-14", outlet_name: "Shop One", question_key: "shelf_photo" },
        { visit_date: "2026-10-14", outlet_name: "Shop One", question_key: "shelf_photo" },
        { visit_date: "2026-10-14", outlet_name: "Shop One", question_key: "task" },
        { visit_date: "2026-10-15", outlet_name: "Żabka: Main/1", question_key: "shelf_photo" },
      ]),
    ).toEqual([
      "2026-10-14_Shop-One_shelf_photo_1.jpg",
      "2026-10-14_Shop-One_shelf_photo_2.jpg",
      "2026-10-14_Shop-One_task_1.jpg",
      "2026-10-15_Żabka--Main-1_shelf_photo_1.jpg",
    ]);
    expect(namePart("  ")).toBe("-");
    expect(namePart("x".repeat(100))).toHaveLength(60);
  });

  test("photos one by one, a missing one left out; the ZIP reads back", async () => {
    const files: Record<string, string> = { a: "photo-a", c: "photo-c" };
    const progress: number[] = [];
    const archive = writeZip({
      photos: [
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "a" },
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "b" },
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "c" },
      ],
      open: async (key) => (files[key] === undefined ? undefined : Readable.from([files[key]])),
      onPhoto: (n) => void progress.push(n),
    });
    const [zip, result] = await Promise.all([buffer(archive.output as Readable), archive.done]);
    expect(result).toEqual({ packed: 2, missing: 1 });
    expect(progress).toEqual([1, 2, 3]);
    expect(readZip(zip).map((e) => [e.name, e.data.toString()])).toEqual([
      ["2026-10-14_Shop_q_1.jpg", "photo-a"],
      ["2026-10-14_Shop_q_2.jpg", "photo-c"],
    ]);
  });

  test("a failing photo fails the archive", async () => {
    const archive = writeZip({
      photos: [
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "a" },
      ],
      open: () => Promise.reject(new Error("storage down")),
    });
    await expect(archive.done).rejects.toThrow("storage down");
    await expect(buffer(archive.output as Readable)).rejects.toThrow("storage down");
  });

  test("an aborted archive closes the photo being read and fails instead of waiting", async () => {
    // A photo that never ends by itself: the archive waits for its reader (the upload).
    const photo = new Readable({ read() {} });
    const archive = writeZip({
      photos: [
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "a" },
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "b" },
      ],
      open: async () => photo,
    });
    await new Promise((resolve) => setImmediate(resolve));
    archive.abort(new Error("upload failed"));
    archive.abort(new Error("again"));
    await expect(archive.done).rejects.toThrow("upload failed");
    expect(photo.destroyed).toBe(true);
    expect((archive.output as Readable).destroyed).toBe(true);
  });

  test("aborted while a photo is being opened: it is closed at once", async () => {
    const photo = new Readable({ read() {} });
    let opened: (r: Readable) => void = () => {};
    const archive = writeZip({
      photos: [
        { visit_date: "2026-10-14", outlet_name: "Shop", question_key: "q", storage_key: "a" },
      ],
      open: () => new Promise((resolve) => (opened = resolve)),
    });
    await new Promise((resolve) => setImmediate(resolve));
    archive.abort(new Error("upload failed"));
    opened(photo);
    await expect(archive.done).rejects.toThrow("upload failed");
    expect(photo.destroyed).toBe(true);
  });

  test("the key of a file", () => {
    expect(exportKey("p", "e", new Date("2026-01-31T23:00:00Z"), "zip")).toBe(
      "exports/p/2026/01/e.zip",
    );
  });
});
