// The Excel file of an export (RFC-5 «Выгрузка в Excel», ADR-0076 п. 2): ExcelJS writes it as a
// stream, row by row, without holding the rows in memory. Sheet «Data» — the report with headers by
// the labels of its fields, numbers as numbers, dates as dates, money in the project's currency;
// sheet «Parameters» — the report, its filters, period, who and when. The API wrote the texts of
// the export in the language of its request; the worker writes its own in the same language
// (`report_export.locale`, ADR-0094 п. 8).
import type { Writable } from "node:stream";
import type { ExportColumn } from "@sfa/db";
import ExcelJS from "exceljs";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** More rows than the export may take (RFC-5: up to 1 million; «narrow the period»). */
export class TooManyRowsError extends Error {
  constructor(max: number) {
    super(`more than ${max} rows`);
  }
}

export interface Cell {
  value: string | number | boolean | Date | null;
  /** Excel number format. */
  numFmt?: string | undefined;
}

/** Languages of an export. */
export type ExportLocale = "en" | "ru";

/** Texts the worker writes itself: the sheet «Parameters», its line of rows and some values. */
export const EXPORT_TEXTS = {
  en: {
    parameters: "Parameters",
    rows: "Rows",
    status: { completed: "Completed", cancelled: "Cancelled" } as Record<string, string>,
    photos: (n: number) => (n === 1 ? "1 photo" : `${n} photos`),
  },
  ru: {
    parameters: "Параметры",
    rows: "Строк",
    status: { completed: "Завершён", cancelled: "Отменён" } as Record<string, string>,
    // «фото» does not change with the number.
    photos: (n: number) => `${n} фото`,
  },
} satisfies Record<ExportLocale, unknown>;

/** The wall clock of `at` in `timezone` as a Date whose UTC fields carry it (Excel has no zones). */
export function wallClock(at: Date, timezone: string): Date {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return new Date(
    Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    ),
  );
}

/** `"PLN"` → `#,##0.00 "PLN"`; quotes in the code cannot break the format. */
export function moneyFormat(currency: string | undefined): string {
  return currency === undefined ? "#,##0.00" : `#,##0.00 "${currency.replace(/"/g, "")}"`;
}

const asNumber = (raw: unknown): number | null => {
  if (raw === null || raw === undefined || raw === "") return null;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** The date `YYYY-MM-DD` as an Excel date; anything else — the text. */
function dateCell(text: string): Cell {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T00:00:00Z`) : undefined;
  return date ? { value: date, numFmt: "yyyy-mm-dd" } : { value: text };
}

/**
 * The value of «Answers» (ADR-0087 п. 4, 8) by the question type of its row: yes/no — a boolean,
 * numbers and money — numbers, a date — a date, a period — `from – to`, photos — «N photos».
 */
export function answerCell(
  column: ExportColumn,
  raw: unknown,
  type: unknown,
  locale: ExportLocale = "en",
): Cell {
  if (raw === null || raw === undefined) return { value: null };
  const text = String(raw);
  switch (type) {
    case "boolean":
      return { value: text === "true" };
    case "number":
      return { value: asNumber(raw), numFmt: "#,##0.##" };
    case "money":
      return { value: asNumber(raw), numFmt: moneyFormat(column.currency) };
    case "date":
      return dateCell(text);
    case "daterange":
      return { value: text.replace("/", " – ") };
    case "photo":
      return { value: EXPORT_TEXTS[locale].photos(Number(text)) };
    default:
      return { value: text };
  }
}

/**
 * One value of the query as a cell of the column: `label` is the name of an id (user, outlet,
 * SKU), or the question type of the row for an `answer` value. Numbers come from Postgres as text
 * when they are `numeric`.
 */
export function cellOf(
  column: ExportColumn,
  raw: unknown,
  label: unknown,
  timezone: string,
  locale: ExportLocale = "en",
): Cell {
  if (raw === null || raw === undefined) return { value: null };
  switch (column.type) {
    case "answer":
      return answerCell(column, raw, label, locale);
    case "integer":
      return { value: asNumber(raw), numFmt: "#,##0" };
    // The number of an order (ADR-0140 п. 5): a number to sort and filter by, without separators.
    case "order":
      return { value: asNumber(raw), numFmt: "0" };
    case "number":
    case "seconds":
      return { value: asNumber(raw), numFmt: "#,##0.##" };
    case "percent": {
      // The query gives 33.3 for 33.3 %; Excel keeps a share (0.333) shown as a percent, so that
      // formulas over the cell work with the share.
      const n = asNumber(raw);
      // 15 digits, as Excel keeps them: 33.3 / 100 is 0.333, not 0.33299999999999996.
      return { value: n === null ? null : Number((n / 100).toPrecision(15)), numFmt: "0.0%" };
    }
    case "money":
      return { value: asNumber(raw), numFmt: moneyFormat(column.currency) };
    case "boolean":
      return { value: raw === true || raw === "true" };
    case "date":
      return dateCell(String(raw));
    case "datetime": {
      const at = new Date(String(raw));
      return Number.isNaN(at.getTime())
        ? { value: String(raw) }
        : { value: wallClock(at, timezone), numFmt: "yyyy-mm-dd hh:mm" };
    }
    case "user":
    case "outlet":
    case "product":
      return { value: typeof label === "string" ? label : String(raw) };
    case "visit_status":
      return { value: EXPORT_TEXTS[locale].status[String(raw)] ?? String(raw) };
    default: {
      const text = String(raw);
      return { value: column.options?.[text] ?? text };
    }
  }
}

const WIDTH: Record<string, number> = { date: 12, datetime: 17, boolean: 8 };

type Batch = Record<string, unknown>[];

/** One sheet of data: a view of the report. */
export interface ExcelSheet {
  name: string;
  columns: ExportColumn[];
  labelled: number[];
  /**
   * Hands `write` a function giving the next batch of rows `c0…`, `l<i>` (empty — no more), e.g.
   * from a cursor opened for the time of the call, and returns what `write` returns.
   */
  read<T>(write: (next: () => Promise<Batch>) => Promise<T>): Promise<T>;
}

export interface ExcelInput {
  /** Sheets of data in their order; «Parameters» follows them. */
  sheets: ExcelSheet[];
  /** Rows of all sheets together. */
  maxRows: number;
  timezone: string;
  parameters: [string, string][];
  /** Language of the texts the worker writes; unset — English. */
  locale?: ExportLocale | undefined;
  /** Rows written so far in all sheets, after each batch. */
  onRows?: (rows: number) => Promise<void> | void;
}

/** Writes the workbook to `out` and ends it; returns the number of rows of all data sheets. */
export async function writeExcel(input: ExcelInput, out: Writable): Promise<number> {
  const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({
    stream: out,
    useStyles: true,
    useSharedStrings: false,
  });
  const texts = EXPORT_TEXTS[input.locale ?? "en"];
  let rows = 0;
  for (const sheet of input.sheets) {
    const data = workbook.addWorksheet(sheet.name, { views: [{ state: "frozen", ySplit: 1 }] });
    // Hidden columns are data of the row, not columns of the sheet (ADR-0087 п. 4).
    const shown = sheet.columns.flatMap((column, i) => (column.hidden ? [] : [{ column, i }]));
    const typeAt = sheet.columns.findIndex((c) => c.field === "answer.type");
    data.columns = shown.map(({ column: c }) => ({
      header: c.label,
      width: WIDTH[c.type] ?? Math.min(40, Math.max(10, c.label.length + 2)),
    }));
    data.getRow(1).font = { bold: true };
    data.getRow(1).commit();
    const labelled = new Set(sheet.labelled);
    let line = 1;
    await sheet.read(async (next) => {
      for (;;) {
        const batch = await next();
        if (batch.length === 0) break;
        for (const raw of batch) {
          rows += 1;
          if (rows > input.maxRows) throw new TooManyRowsError(input.maxRows);
          line += 1;
          const row = data.getRow(line);
          shown.forEach(({ column, i }, n) => {
            const label =
              column.type === "answer"
                ? raw[`c${typeAt}`]
                : labelled.has(i)
                  ? raw[`l${i}`]
                  : undefined;
            const cell = cellOf(column, raw[`c${i}`], label, input.timezone, input.locale);
            const target = row.getCell(n + 1);
            target.value = cell.value;
            if (cell.numFmt !== undefined) target.numFmt = cell.numFmt;
          });
          row.commit();
        }
        await input.onRows?.(rows);
      }
    });
    data.commit();
  }
  const params = workbook.addWorksheet(texts.parameters);
  params.columns = [{ width: 16 }, { width: 80 }];
  for (const [name, value] of [...input.parameters, [texts.rows, String(rows)]] as const) {
    const row = params.addRow([name, value]);
    row.getCell(1).font = { bold: true };
    row.commit();
  }
  params.commit();
  await workbook.commit();
  return rows;
}
