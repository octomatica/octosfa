// Photo retention in the admin app (task 7.4, В3, ADR-0086): the reminder on the home page before
// the first deletion, the texts of the settings and the plate of a deleted photo.
import type { components } from "@sfa/api-client";
import { intlLocale } from "@/i18n/format";
import { dateText } from "./visit-format";

export type PhotoRetention = components["schemas"]["PhotoRetention"];
export type PhotoRetentionPreview = components["schemas"]["PhotoRetentionPreview"];

/** Bounds of the term the API takes (`UpdatePhotoRetentionRequest`). */
export const RETENTION_MONTHS = { min: 1, max: 120 } as const;

/** В3: the reminder shows 3 months, 1 month and 2 weeks before the first deletion. */
export type ReminderStep = "3m" | "1m" | "2w";

/** `YYYY-MM-DD` `months` calendar months before `date` (the end of a shorter month is kept). */
export function monthsBefore(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return first.toISOString().slice(0, 10);
}

/**
 * The step of the reminder on `today` (both `YYYY-MM-DD` of the project), or none: not before the
 * first deletion, more than 3 months before it, or no photo to delete. A deletion already due shows
 * the last step.
 */
export function reminderStep(retention: PhotoRetention, today: string): ReminderStep | undefined {
  const next = retention.next_deletion;
  if (retention.deletion_started || !next) return undefined;
  if (daysBetween(today, next.date) <= 14) return "2w";
  if (today >= monthsBefore(next.date, 1)) return "1m";
  if (today >= monthsBefore(next.date, 3)) return "3m";
  return undefined;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** «1 240 photos taken before 15 Jan 2026 will be deleted on 15 Jan 2027» (В3). */
export function reminderText(retention: PhotoRetention): string {
  const next = retention.next_deletion;
  if (!next) return "";
  const before = dateText(monthsBefore(next.date, retention.months));
  return `${countText(next.count)} taken before ${before} will be deleted on ${dateText(next.date)}`;
}

/** «Next deletion: 15 Jan 2027 — 120 photos» (settings, once deletion has started). */
export function nextDeletionText(retention: PhotoRetention): string {
  const next = retention.next_deletion;
  if (!next) return "No photos to delete yet";
  return `Next deletion: ${dateText(next.date)} — ${countText(next.count)}`;
}

/** What a confirmation of a shorter term says (В3), or the plain «Save» of a longer one. */
export function shorterText(preview: PhotoRetentionPreview): string {
  const soon = preview.soon;
  const next = preview.next_deletion;
  const base = `Photos will be kept ${preview.months} ${preview.months === 1 ? "month" : "months"} after upload.`;
  if (soon) {
    return `${base} ${countText(soon.count)} will be deleted on ${dateText(soon.date)}. Deleted photos cannot be restored.`;
  }
  const first = next ? ` Next deletion: ${dateText(next.date)} — ${countText(next.count)}.` : "";
  return `${base} No photo is deleted earlier than 14 days from now.${first}`;
}

/** «1 photo», «1 240 photos». */
export function countText(count: number): string {
  const number = new Intl.NumberFormat(intlLocale()).format(count).replace(/,/g, " ");
  return `${number} ${count === 1 ? "photo" : "photos"}`;
}

/** The plate of a photo deleted by retention: «Deleted by retention policy, 15 Jan 2027». */
export function deletedText(deletedAt: string, timeZone: string): string {
  const day = new Intl.DateTimeFormat(intlLocale(), {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(deletedAt));
  return `Deleted by retention policy, ${day}`;
}

/** Key of the dismissed step in the browser: the next step shows again (В3). */
export const reminderKey = (projectId: string, step: ReminderStep, date: string) =>
  `sfa.retention-reminder.${projectId}.${date}.${step}`;
