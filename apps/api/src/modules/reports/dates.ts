// Dates of reports (ADR-0064 п. 5): «today» in the project's time zone and the relative periods of
// RFC-5 (`today`, `last_7_days`, `last_30_days`, `this_month`, `prev_month`).
import type { RelativeDate } from "@sfa/config";

/** A period of local dates, both ends inclusive, as `YYYY-MM-DD`. */
export interface Period {
  from: string;
  to: string;
}

export type Relative = RelativeDate["relative"];

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `text` is an existing calendar date `YYYY-MM-DD`. */
export function isCalendarDate(text: string): boolean {
  const m = CALENDAR_DATE.exec(text);
  if (m === null) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === text;
}

/** The local date at `at` in the IANA time zone `timezone`. */
export function localDate(at: Date, timezone: string): string {
  // en-CA prints dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
const iso = (d: Date) => d.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const [y, m, d] = parts(date);
  return iso(new Date(Date.UTC(y, m - 1, d + days)));
}

/** The period a relative value means on the day `today` (ADR-0064 п. 5). */
export function relativePeriod(relative: Relative, today: string): Period {
  const [y, m] = parts(today);
  switch (relative) {
    case "today":
      return { from: today, to: today };
    case "last_7_days":
      return { from: addDays(today, -6), to: today };
    case "last_30_days":
      return { from: addDays(today, -29), to: today };
    case "this_month":
      return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: today };
    case "prev_month":
      return {
        from: iso(new Date(Date.UTC(y, m - 2, 1))),
        to: iso(new Date(Date.UTC(y, m - 1, 0))),
      };
  }
}
