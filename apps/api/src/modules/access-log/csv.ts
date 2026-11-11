// The CSV statement of the access log (slice 7 В5): what we hand to a client asking who of us saw
// their data. RFC 4180, UTF-8 with BOM (Excel opens it as UTF-8), `,` as the delimiter, times in UTC.
import { messages } from "../../i18n/index.ts";
import type { Entry } from "./repository.ts";

const HEADER = [
  "Time (UTC)",
  "Platform admin",
  "Email",
  "Client",
  "Project",
  "Method",
  "Route",
  "Status",
  "Request ID",
];

/**
 * A field as CSV: quoted when it holds a delimiter, a quote or a line break. A value starting with
 * `=`, `+`, `-`, `@`, tab or CR gets a leading `'` so a spreadsheet never runs it as a formula
 * (names are typed by people).
 */
export function csvField(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Byte order mark: Excel opens the file as UTF-8 only with it. */
const BOM = String.fromCharCode(0xfeff);

const timeOf = (at: Date) =>
  at
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, "");

export function entriesCsv(entries: readonly Entry[]): string {
  const lines = [
    HEADER,
    ...entries.map((e) => [
      timeOf(e.at),
      e.user ? (e.user.name ?? e.user.id) : messages().accessLog.apiKey(e.apiKey?.prefix ?? ""),
      e.user?.email ?? "",
      e.tenant.name ?? e.tenant.id,
      e.project ? (e.project.name ?? e.project.id) : "",
      e.method,
      e.route,
      e.status === null ? "" : String(e.status),
      e.requestId,
    ]),
  ];
  return `${BOM}${lines.map((fields) => fields.map(csvField).join(",")).join("\r\n")}\r\n`;
}
