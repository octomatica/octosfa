// Settings «Location log» of a project in the admin app (task L.6, ADR-0124 п. 9–10): the switch and
// the term in days, its check and the text that confirms a shorter term.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";

export type LocationSettings = components["schemas"]["LocationSettings"];

/** The term the API takes (`location-settings`, В2). */
export const LOCATION_RETENTION_DAYS = { min: 7, max: 365 } as const;

/** The form as typed: the term stays text until it is checked. */
export interface LocationForm {
  enabled: boolean;
  days: string;
}

export const formOf = (s: LocationSettings): LocationForm => ({
  enabled: s.enabled,
  days: String(s.retention_days),
});

/** The term of the form, or undefined when it is not a whole number of the range. */
export function daysOf(form: LocationForm): number | undefined {
  const n = Number(form.days);
  return form.days.trim() !== "" &&
    Number.isInteger(n) &&
    n >= LOCATION_RETENTION_DAYS.min &&
    n <= LOCATION_RETENTION_DAYS.max
    ? n
    : undefined;
}

/** What is wrong with the term; undefined — the form can be saved. */
export const daysError = (form: LocationForm): string | undefined =>
  daysOf(form) === undefined
    ? t().locationSettings.range(LOCATION_RETENTION_DAYS.min, LOCATION_RETENTION_DAYS.max)
    : undefined;

/** The body of `PATCH …/location-settings` of a valid form. */
export function bodyOf(form: LocationForm): LocationSettings | undefined {
  const days = daysOf(form);
  return days === undefined ? undefined : { enabled: form.enabled, retention_days: days };
}

export const changed = (saved: LocationSettings, body: LocationSettings): boolean =>
  body.enabled !== saved.enabled || body.retention_days !== saved.retention_days;

/**
 * A shorter term deletes points within the hour (the retention job runs hourly, ADR-0124 п. 10) and
 * a longer one brings nothing back: it is confirmed first.
 */
export const shorter = (saved: LocationSettings, body: LocationSettings): boolean =>
  body.retention_days < saved.retention_days;
