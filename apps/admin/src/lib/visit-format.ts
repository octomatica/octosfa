// How the visit list and card show times, coordinates and answers (task 1.11, RFC-0 «Исполнение»).
// Times are shown in the outlet's time zone: the list is filtered by the outlet's local date
// (ADR-0003), so its times read the same way.
import type { components } from "@sfa/api-client";

type Schemas = components["schemas"];
export type VisitDetail = Schemas["VisitDetail"];
export type VisitLocation = Schemas["VisitLocation"];
export type VisitPhoto = Schemas["VisitPhoto"];

/** `09:05` in `timeZone`. */
export function localTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

/** `17 Oct 2026, 09:05` in `timeZone`. */
export function localDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

export const NO_COORDINATES = "No coordinates";

/** `52.23000, 21.01000 (±8 m)`; without a location — «No coordinates» (S1-6). */
export function location(loc: VisitLocation | null): string {
  if (!loc) return NO_COORDINATES;
  const accuracy = loc.accuracy_m === null ? "" : ` (±${Math.round(loc.accuracy_m)} m)`;
  return `${loc.latitude.toFixed(5)}, ${loc.longitude.toFixed(5)}${accuracy}`;
}

export const NO_ANSWER = "—";

/** A non-photo answer as text: true/false — Yes/No, a string as it is, anything else — its JSON. */
export function answerText(value: unknown): string {
  if (value === undefined || value === null) return NO_ANSWER;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "string" ? value : JSON.stringify(value);
}

export interface CardQuestion {
  key: string;
  label: string;
  type: string;
  /** `undefined` — not answered. */
  value: unknown;
  photos: VisitPhoto[];
}

export interface CardBlock {
  key: string;
  title: string;
  questions: CardQuestion[];
}

export interface CardContent {
  blocks: CardBlock[];
  /** Answers and photos whose key is not in the template (or the template is unknown). */
  other: { key: string; value: unknown; photos: VisitPhoto[] }[];
}

/** Answers and photos of a visit by the blocks of its template. */
export function cardContent(visit: VisitDetail): CardContent {
  const answers = new Map(visit.answers.map((a) => [a.question_key, a.value]));
  const photos = new Map<string, VisitPhoto[]>();
  for (const p of visit.photos)
    photos.set(p.question_key, [...(photos.get(p.question_key) ?? []), p]);
  const placed = new Set<string>();
  const blocks = (visit.template?.blocks ?? []).map((b) => ({
    key: b.key,
    title: b.title,
    questions: b.questions.map((q) => {
      placed.add(q.key);
      return { ...q, value: answers.get(q.key), photos: photos.get(q.key) ?? [] };
    }),
  }));
  const otherKeys = [...new Set([...answers.keys(), ...photos.keys()])].filter(
    (k) => !placed.has(k),
  );
  return {
    blocks,
    other: otherKeys.map((key) => ({
      key,
      value: answers.get(key),
      photos: photos.get(key) ?? [],
    })),
  };
}
