// Exports of reports to Excel and of photos to ZIP (task 5.9, ADR-0076, В3): texts of an export's
// state, its size, the number of the header badge, and starting the download of a file.
import type { components } from "@sfa/api-client";
import { intlLocale } from "@/i18n/format";

export type ReportExport = components["schemas"]["ReportExport"];

/** Why an export failed, in words (codes of `ReportExport.error`). */
const FAILURES: Record<string, string> = {
  too_many_rows: "The report has more than 1,000,000 rows. Narrow the period and try again.",
  too_heavy: "The report took too long to prepare. Narrow the period or the filters and try again.",
  stopped:
    "Preparing the file stopped several times. Narrow the period or the filters and try again.",
};

export function failureText(error: string | null): string {
  return (error && FAILURES[error]) ?? "The file could not be prepared. Try again.";
}

/** «12.3 MB». */
export function sizeText(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** What is going on: «Waiting…», «1,200 rows», «40 of 120 photos», «Ready · 1.2 MB», «Failed». */
export function stateText(e: ReportExport): string {
  switch (e.status) {
    case "queued":
      return "Waiting to start…";
    case "running":
      if (e.kind === "zip" && e.total !== null) return `${e.done} of ${e.total} photos`;
      return `${e.done.toLocaleString(intlLocale())} rows`;
    case "done":
      return `Ready · ${sizeText(e.size_bytes)}`;
    case "failed":
      return "Failed";
  }
}

/** The badge of the header: ready exports nobody has downloaded yet (ADR-0076 п. 7). */
export function readyCount(exports: readonly ReportExport[]): number {
  return exports.filter((e) => e.status === "done" && !e.downloaded).length;
}

/** Starts the browser's download of a presigned link (the file is sent as an attachment). */
export function startDownload(url: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
}
