// Expansion of plan rules into planned visits (task 3.2, ADR-0039 п. 5). Pure: dates are calendar
// days `YYYY-MM-DD` with no time of day, so a clock change never moves a visit to another day; the
// only place a time zone matters is «today» of an outlet or a project (`localDate`).

/** A rule as the expansion reads it (ADR-0036 п. 3). */
export interface ExpandableRule {
  id: string;
  userId: string;
  outletId: string;
  /** ISO days 1 = Monday … 7 = Sunday; `null` — a one-off visit on `validFrom`. */
  weekdays: readonly number[] | null;
  cycleWeeks: number;
  validFrom: string;
  /** `null` — open-ended. */
  validTo: string | null;
  templateKey: string | null;
  position: number | null;
  createdAt: Date;
}

/** One planned visit: «user × outlet × date» and the rule that owns it. */
export interface PlannedVisit {
  userId: string;
  outletId: string;
  date: string;
  ruleId: string;
  templateKey: string | null;
  position: number | null;
}

const DAY_MS = 86_400_000;

const toDays = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDays = (days: number) => new Date(days * DAY_MS).toISOString().slice(0, 10);

/** `date` plus `days` calendar days. */
export const addDays = (date: string, days: number) => fromDays(toDays(date) + days);

/** ISO day of the week: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  // 1970-01-01 was a Thursday (ISO 4).
  return ((((toDays(date) + 3) % 7) + 7) % 7) + 1;
}

/** Monday of the week of `date`. */
const weekStart = (date: string) => toDays(date) - (isoWeekday(date) - 1);

/** Whether `YYYY-MM-DD` is a real calendar date. */
export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const days = toDays(value);
  return Number.isFinite(days) && fromDays(days) === value;
}

/** Calendar date of `instant` in the IANA time zone `timezone`. */
export function localDate(timezone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Whether the rule plans a visit on `date`. */
export function plansOn(rule: Omit<ExpandableRule, "id" | "userId" | "outletId">, date: string) {
  if (date < rule.validFrom) return false;
  if (rule.weekdays === null) return date === rule.validFrom;
  if (rule.validTo !== null && date > rule.validTo) return false;
  if (!rule.weekdays.includes(isoWeekday(date))) return false;
  const weeks = (weekStart(date) - weekStart(rule.validFrom)) / 7;
  return weeks % rule.cycleWeeks === 0;
}

/** Dates from `from` to `to` (both included) the rule plans visits on. */
export function ruleDates(
  rule: Omit<ExpandableRule, "id" | "userId" | "outletId">,
  from: string,
  to: string,
): string[] {
  const dates: string[] = [];
  const start = from > rule.validFrom ? from : rule.validFrom;
  const end = rule.validTo !== null && rule.validTo < to ? rule.validTo : to;
  for (let d = toDays(start); d <= toDays(end); d++) {
    const date = fromDays(d);
    if (plansOn(rule, date)) dates.push(date);
  }
  return dates;
}

/**
 * Which of two rules owns a day both plan (ADR-0039 п. 5): the smaller `position` (empty — after
 * the given ones), then the earlier rule, then by id.
 */
export function ownerOrder(a: ExpandableRule, b: ExpandableRule): number {
  if (a.position !== b.position) {
    if (a.position === null) return 1;
    if (b.position === null) return -1;
    return a.position - b.position;
  }
  const created = a.createdAt.getTime() - b.createdAt.getTime();
  if (created !== 0) return created;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Planned visits of the rules: one per «user × outlet × date» with its owning rule. `range` gives
 * the dates for each outlet (its «today» differs by time zone); an outlet without a range gets none.
 */
export function expand(
  rules: readonly ExpandableRule[],
  range: (outletId: string) => { from: string; to: string } | undefined,
): PlannedVisit[] {
  const owners = new Map<string, { rule: ExpandableRule; date: string }>();
  for (const rule of rules) {
    const dates = range(rule.outletId);
    if (!dates) continue;
    for (const date of ruleDates(rule, dates.from, dates.to)) {
      const key = `${rule.userId}|${rule.outletId}|${date}`;
      const owner = owners.get(key);
      if (!owner || ownerOrder(rule, owner.rule) < 0) owners.set(key, { rule, date });
    }
  }
  return [...owners.values()].map(({ rule, date }) => ({
    userId: rule.userId,
    outletId: rule.outletId,
    date,
    ruleId: rule.id,
    templateKey: rule.templateKey,
    position: rule.position,
  }));
}

/**
 * Dates an outlet's planned visits are written for (ADR-0039 п. 5): from the outlet's «today» to
 * the project's «today» + 7, or the outlet's if it is later.
 */
export function windowOf(outletToday: string, projectToday: string): { from: string; to: string } {
  const last = outletToday > projectToday ? outletToday : projectToday;
  return { from: outletToday, to: addDays(last, 7) };
}
