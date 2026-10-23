// Exports of reports to Excel and of photos to ZIP (task 5.9, ADR-0076, В3): texts of an export's
// state, its size, the number of the header badge, and starting the download of a file.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";

export type ReportExport = components["schemas"]["ReportExport"];

/** Why an export failed, in words (codes of `ReportExport.error`). */
export function failureText(error: string | null): string {
  const texts = t().exports;
  return (error && texts.failures[error]) ?? texts.failedGeneric;
}

/** «12.3 MB». */
export function sizeText(bytes: number | null): string {
  if (bytes === null) return "";
  const names = t().exports.units;
  if (bytes < 1024) return `${bytes} ${names.b}`;
  const units = [names.kb, names.mb, names.gb];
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
  const texts = t().exports;
  switch (e.status) {
    case "queued":
      return texts.waiting;
    case "running":
      if (e.kind === "zip" && e.total !== null) return texts.photosOf(e.done, e.total);
      return texts.rows(e.done.toLocaleString(intlLocale()));
    case "done":
      return texts.readySize(sizeText(e.size_bytes));
    case "failed":
      return texts.failedShort;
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
