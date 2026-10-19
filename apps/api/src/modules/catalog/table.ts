// Reading an import file (CSV or XLSX) into a table of strings (task 1.5, RFC-0 «Справочники
// проекта», RFC-3: ExcelJS). Every value stays a string here: an outlet code `00123` must not turn
// into the number 123. Meaning of the columns is decided by outlet-rows.ts.
import ExcelJS from "exceljs";

export type FileFormat = "csv" | "xlsx";

/** One data row: its number as the user sees it in the file (the header is row 1). */
export interface TableRow {
  row: number;
  cells: string[];
}

export interface Table {
  header: string[];
  rows: TableRow[];
}

/** Why the whole file cannot be read; the message is safe to show (no file contents in it). */
export class FileError extends Error {}

/** Rows of data per file: a pilot project has 300–3000 outlets and hundreds of SKU, this leaves room
 * for growth. */
export const MAX_ROWS = 20_000;

export async function readTable(format: FileFormat, content: Buffer): Promise<Table> {
  const lines = format === "csv" ? readCsv(content) : await readXlsx(content);
  return toTable(lines);
}

/** Header from the first non-empty line; data rows without fully empty ones. */
function toTable(lines: { row: number; cells: string[] }[]): Table {
  const filled = lines.filter((l) => l.cells.some((c) => c.trim() !== ""));
  const [first, ...rest] = filled;
  if (!first) throw new FileError("The file is empty: the first row must name the columns");
  if (rest.length > MAX_ROWS) {
    throw new FileError(`Too many rows: at most ${MAX_ROWS} rows per file`);
  }
  return { header: first.cells.map((c) => c.trim()), rows: rest };
}

// ---------------------------------------------------------------------------------------------
// CSV: RFC 4180 (quotes, doubled quotes, line breaks inside quotes), UTF-8 with or without BOM.
// Excel saves CSV with `;` where the decimal separator is a comma, so the delimiter is taken from
// the header line: the most frequent of `,`, `;` and tab outside quotes.

const DELIMITERS = [",", ";", "\t"] as const;

function decodeUtf8(content: Buffer): string {
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(content);
    return text.startsWith("﻿") ? text.slice(1) : text;
  } catch {
    throw new FileError("The CSV file is not in UTF-8: save it as «CSV UTF-8»");
  }
}

function detectDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && counts.has(ch)) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let best: string = ",";
  for (const d of DELIMITERS) if ((counts.get(d) ?? 0) > (counts.get(best) ?? 0)) best = d;
  return best;
}

export function readCsv(content: Buffer): { row: number; cells: string[] }[] {
  const text = decodeUtf8(content);
  const delimiter = detectDelimiter(text);
  const lines: { row: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let lineStart = 1;
  const endCell = () => {
    cells.push(cell);
    cell = "";
  };
  const endLine = () => {
    endCell();
    lines.push({ row: lineStart, cells });
    cells = [];
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else {
        if (ch === "\n") line++;
        cell += ch;
      }
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endLine();
      line++;
      lineStart = line;
    } else cell += ch;
  }
  if (quoted) throw new FileError(`Row ${lineStart}: a quote is opened and never closed`);
  if (cell !== "" || cells.length > 0) endLine();
  return lines;
}

// ---------------------------------------------------------------------------------------------
// XLSX: the first worksheet. Numbers keep their full precision, formulas give their result,
// rich text is joined, dates become ISO dates.

type CellValue = ExcelJS.CellValue;

function cellText(value: CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if ("richText" in value) return value.richText.map((r) => r.text).join("");
  if ("formula" in value || "sharedFormula" in value) {
    return cellText((value as { result?: CellValue }).result ?? null);
  }
  if ("text" in value) return cellText(value.text as CellValue);
  if ("error" in value) return "";
  return "";
}

async function readXlsx(content: Buffer): Promise<{ row: number; cells: string[] }[]> {
  const workbook = new ExcelJS.Workbook();
  try {
    // ExcelJS types the argument as its own Buffer interface; a Node Buffer is what it reads.
    await workbook.xlsx.load(content as unknown as ExcelJS.Buffer);
  } catch {
    throw new FileError("The file is not a valid XLSX workbook");
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new FileError("The workbook has no worksheets");
  const lines: { row: number; cells: string[] }[] = [];
  sheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    const cells: string[] = [];
    // `row.values` is 1-based with a hole at 0; cells before the last filled one may be empty.
    for (let col = 1; col <= row.cellCount; col++) cells.push(cellText(row.getCell(col).value));
    lines.push({ row: rowNumber, cells });
  });
  return lines;
}
