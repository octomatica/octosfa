// How the visit list and card show times, coordinates and answers (tasks 1.11 and 2.14, RFC-0
// «Исполнение»).
// Times are shown in the outlet's time zone: the list is filtered by the outlet's local date
// (ADR-0003), so its times read the same way.
import type { components } from "@sfa/api-client";
import { isExistingDate } from "@sfa/config";
import { t } from "@/i18n";
import { intlLocale } from "@/i18n/format";

type Schemas = components["schemas"];
export type VisitDetail = Schemas["VisitDetail"];
export type VisitLocation = Schemas["VisitLocation"];
export type VisitPhoto = Schemas["VisitPhoto"];
export type VisitQuestion = Schemas["VisitQuestion"];
export type VisitProduct = Schemas["VisitProduct"];

/** `09:05` in `timeZone`. */
export function localTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** `17 Oct 2026, 09:05` in `timeZone`. */
export function localDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat(intlLocale(), {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** «No coordinates» in the current language. */
export const noCoordinates = () => t().visits.noCoordinates;

/** `52.23000, 21.01000 (±8 m)`; without a location — «No coordinates» (S1-6). */
export function location(loc: VisitLocation | null): string {
  if (!loc) return noCoordinates();
  const accuracy = loc.accuracy_m === null ? "" : t().visits.accuracy(Math.round(loc.accuracy_m));
  return `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}${accuracy}`;
}

export const NO_ANSWER = "—";

// ---------------------------------------------------------------------------------------------
// Slice 3 (task 3.6, S3-3…S3-5): duration, geofence, cancellation, correction, clock skew.

export type VisitSummary = Schemas["VisitSummary"];

export const STATUS_LABELS: Record<VisitSummary["status"], string> = {
  get in_progress() {
    return t().visits.statuses.in_progress;
  },
  get completed() {
    return t().visits.statuses.completed;
  },
  get cancelled() {
    return t().visits.statuses.cancelled;
  },
};

/** `Completed`, `Completed, corrected` or `Cancelled`. */
export function statusText(v: Pick<VisitSummary, "status" | "corrected_at">): string {
  const status = STATUS_LABELS[v.status];
  return v.corrected_at ? t().visits.corrected(status) : status;
}

/** `45 s`, `2 min`, `1 h 5 min`; `null` — `—` (app builds before slice 3 did not send it). */
export function durationText(seconds: number | null): string {
  if (seconds === null) return NO_ANSWER;
  const v = t().visits;
  if (seconds < 60) return v.seconds(seconds);
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return v.minutes(minutes);
  const rest = minutes % 60;
  const hours = Math.floor(minutes / 60);
  return rest === 0 ? v.hours(hours) : v.hoursMinutes(hours, rest);
}

/**
 * The duration flag of the template (ADR-0040 п. 4): `shorter than 5 min`, `longer than 120 min`;
 * without the bounds (the list) — `too short`, `too long`. `undefined` — no flag.
 */
export function durationFlagText(
  flag: VisitSummary["duration_flag"],
  bounds?: { min_minutes: number | null; max_minutes: number | null } | null,
): string | undefined {
  const v = t().visits;
  if (flag === "short") {
    return bounds?.min_minutes != null ? v.shorterThan(bounds.min_minutes) : v.tooShort;
  }
  if (flag === "long") {
    return bounds?.max_minutes != null ? v.longerThan(bounds.max_minutes) : v.tooLong;
  }
  return undefined;
}

/** Duration with its flag: `2 min, too short`. */
export function durationWithFlag(
  v: Pick<VisitSummary, "duration_seconds" | "duration_flag">,
  bounds?: { min_minutes: number | null; max_minutes: number | null } | null,
): string {
  const flag = durationFlagText(v.duration_flag, bounds);
  return flag ? `${durationText(v.duration_seconds)}, ${flag}` : durationText(v.duration_seconds);
}

/** The geofence of the list: `Outside`, `Inside`, `—` (no coordinates). */
export function geofenceText(outside: boolean | null): string {
  if (outside === null) return NO_ANSWER;
  return outside ? t().visits.outside : t().visits.inside;
}

/** `300 m`, `1.2 km`. */
export function distanceText(metres: number): string {
  const v = t().visits;
  return metres < 1000
    ? v.metres(metres)
    : v.km(
        new Intl.NumberFormat(intlLocale(), {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        }).format(metres / 1000),
      );
}

/**
 * The card: `300 m from the outlet, outside the geofence`; no start coordinates — «No coordinates»;
 * coordinates but no distance (the outlet has none) — «Not computed».
 */
export function geofenceDetail(
  v: Pick<VisitDetail, "start" | "distance_m" | "outside_geofence">,
): string {
  if (v.start === null) return noCoordinates();
  if (v.distance_m === null) return t().visits.notComputed;
  return t().visits.fromOutlet(distanceText(v.distance_m), v.outside_geofence === true);
}

/**
 * RFC-1 «Время»: how far the device clock was from the server's when the visit was sent —
 * `15 min ahead`, `3 min behind`, `in sync` (under a minute).
 */
export function clockSkewText(seconds: number): string {
  const minutes = Math.round(Math.abs(seconds) / 60);
  if (minutes === 0) return t().visits.inSync;
  const amount = minutes < 60 ? t().visits.minutes(minutes) : durationText(minutes * 60);
  return t().visits.skew(amount, seconds > 0);
}

/** `17 Oct 2026` of a `YYYY-MM-DD` date, as it is (no time zone); `undefined` — not a date. */
export function dateText(value: unknown): string | undefined {
  if (typeof value !== "string" || !isExistingDate(value)) return undefined;
  const date = new Date(`${value}T00:00:00Z`);
  return new Intl.DateTimeFormat(intlLocale(), {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

const json = (value: unknown) => JSON.stringify(value);

/**
 * A non-photo answer as text by its question (task 2.14, S2-A1): true/false — Yes/No, a number
 * with its unit, money with the currency, options by `label`, a date as `17 Oct 2026`, a period as
 * «From … to …». A value not in the format of its type (or without a question) — as it is: a
 * string, anything else its JSON.
 */
export function answerText(
  value: unknown,
  question?: {
    type: string;
    unit?: string | undefined;
    options?: VisitQuestion["options"] | undefined;
  },
  currency?: string | null,
): string {
  if (value === undefined || value === null) return NO_ANSWER;
  if (typeof value === "boolean") return value ? t().visits.yes : t().visits.no;
  const label = (key: unknown) =>
    question?.options?.find((o) => o.key === key)?.label ??
    (typeof key === "string" ? key : json(key));
  switch (question?.type) {
    case "number":
      if (typeof value === "number")
        return question.unit ? `${value} ${question.unit}` : `${value}`;
      break;
    case "money":
      if (typeof value === "string") return currency ? `${value} ${currency}` : value;
      break;
    case "select":
      return label(value);
    case "multiselect":
      if (Array.isArray(value)) return value.length === 0 ? NO_ANSWER : value.map(label).join(", ");
      break;
    case "date":
      return dateText(value) ?? (typeof value === "string" ? value : json(value));
    case "daterange": {
      const range = value as { from?: unknown; to?: unknown };
      const from = dateText(range.from);
      const to = dateText(range.to);
      if (from && to) return t().visits.period(from, to);
      break;
    }
  }
  return typeof value === "string" ? value : json(value);
}

/** `chain: Lidl, format: super`, by name; none — «—». */
export function attributesText(attrs: Record<string, string>): string {
  const names = Object.keys(attrs).sort();
  return names.length === 0 ? NO_ANSWER : names.map((n) => `${n}: ${attrs[n]}`).join(", ");
}

/** `SKU-1 · Cola 0.5 l` */
export const productText = (p: VisitProduct) =>
  p.external_code ? `${p.external_code} · ${p.name}` : p.name;

export interface CardAnswer {
  /** `undefined` — not answered. */
  value: unknown;
  photos: VisitPhoto[];
}

export interface CardQuestion extends CardAnswer {
  key: string;
  label: string;
  type: string;
  unit?: string | undefined;
  options?: VisitQuestion["options"];
}

export interface CardSingleBlock {
  repeat: "single";
  key: string;
  title: string;
  questions: CardQuestion[];
}

/** A per_product block as a table «SKU × question» (S2-A1). */
export interface CardProductBlock {
  repeat: "per_product";
  key: string;
  title: string;
  questions: VisitQuestion[];
  rows: { product: VisitProduct; answers: CardAnswer[] }[];
}

export type CardBlock = CardSingleBlock | CardProductBlock;

export interface CardContent {
  blocks: CardBlock[];
  /**
   * Answers and photos whose key is not in the template (or the template is unknown), or whose SKU
   * does not fit the block of their question.
   */
  other: { key: string; productId: string | null; value: unknown; photos: VisitPhoto[] }[];
}

/** One answer of a visit: the question and the SKU of a per_product block. */
const slot = (key: string, productId: string | null) => `${key}\u0000${productId ?? ""}`;

/** Answers and photos of a visit by the blocks of its template; per_product blocks by SKU rows. */
export function cardContent(visit: VisitDetail): CardContent {
  const answers = new Map(visit.answers.map((a) => [slot(a.question_key, a.product_id), a]));
  const photos = new Map<string, VisitPhoto[]>();
  for (const p of visit.photos) {
    const at = slot(p.question_key, p.product_id);
    photos.set(at, [...(photos.get(at) ?? []), p]);
  }
  const placed = new Set<string>();
  const take = (key: string, productId: string | null): CardAnswer => {
    const at = slot(key, productId);
    placed.add(at);
    return { value: answers.get(at)?.value, photos: photos.get(at) ?? [] };
  };
  const blocks = (visit.template?.blocks ?? []).map((b): CardBlock => {
    if (b.repeat === "per_product") {
      return {
        repeat: "per_product",
        key: b.key,
        title: b.title,
        questions: b.questions,
        rows: b.products.map((product) => ({
          product,
          answers: b.questions.map((q) => take(q.key, product.id)),
        })),
      };
    }
    return {
      repeat: "single",
      key: b.key,
      title: b.title,
      questions: b.questions.map((q) => ({ ...q, ...take(q.key, null) })),
    };
  });
  const other = new Map<string, CardContent["other"][number]>();
  const leftover = (key: string, productId: string | null) => {
    const at = slot(key, productId);
    if (placed.has(at) || other.has(at)) return;
    other.set(at, { key, productId, value: answers.get(at)?.value, photos: photos.get(at) ?? [] });
  };
  for (const a of visit.answers) leftover(a.question_key, a.product_id);
  for (const p of visit.photos) leftover(p.question_key, p.product_id);
  return { blocks, other: [...other.values()] };
}
