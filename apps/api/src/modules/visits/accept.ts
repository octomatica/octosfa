// Pure parts of visit acceptance (RFC-1 «Синхронизация вверх», ADR-0017): normalisation and the
// content hash, the local date of the outlet, the photo key and the photo ↔ answer check.
import { createHash } from "node:crypto";
import type { Answer, Template } from "@sfa/config";

/**
 * ADR-0017 п. 3: the identifiers of the body in lower case (RFC 9562: UUIDs compare
 * case-insensitively) — the outlet, the photos and the photo ids listed in the answers of photo
 * questions. Other strings, answer values among them, stay as sent.
 */
export function lowerIds<
  T extends { outlet_id: string; answers: readonly Answer[]; photos: readonly { id: string }[] },
>(body: T): T {
  const photoIds = new Set(body.photos.map((p) => p.id.toLowerCase()));
  // An element of an answer value is a photo id when the photo metadata names it; any other
  // string (a choice, a text) is not an identifier.
  const lowerPhotoId = (v: unknown) =>
    typeof v === "string" && photoIds.has(v.toLowerCase()) ? v.toLowerCase() : v;
  return {
    ...body,
    outlet_id: body.outlet_id.toLowerCase(),
    answers: body.answers.map((a) =>
      Array.isArray(a.value) ? { ...a, value: a.value.map(lowerPhotoId) } : a,
    ),
    photos: body.photos.map((p) => ({ ...p, id: p.id.toLowerCase() })),
  } as T;
}

/** JSON with object keys sorted at every level; arrays keep their order. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * ADR-0017 п. 3: SHA-256 (hex) of the canonical JSON of the parsed, normalised body. Headers
 * (device time) are not content.
 */
export const contentHash = (body: unknown): string =>
  createHash("sha256").update(canonicalJson(body)).digest("hex");

/** Local date (`YYYY-MM-DD`) of `instant` in the IANA zone of the outlet (ADR-0003). */
export function localDate(instant: Date, timeZone: string): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** RFC-1 key `{project}/{yyyy}/{mm}/{visit}/{photo}.jpg`; month of the local date (ADR-0017 п. 7). */
export const photoKey = (projectId: string, date: string, visitId: string, photoId: string) =>
  `${projectId}/${date.slice(0, 4)}/${date.slice(5, 7)}/${visitId}/${photoId}.jpg`;

export interface PhotoMetadata {
  id: string;
  question_key: string;
  source: "camera" | "gallery";
}

/**
 * ADR-0017 п. 5 `invalid_photos`: the photo metadata and the answers of photo questions name the
 * same photos. Every metadata entry has a unique id, a photo question of the template and an
 * answer of that question that lists it; every photo of such an answer has metadata; a gallery
 * photo needs `allow_gallery`. Runs after `validateAnswers` found no errors, so the answers of
 * photo questions are arrays of distinct UUIDs.
 */
export function photosMatchAnswers(
  template: Template,
  answers: readonly Answer[],
  photos: readonly PhotoMetadata[],
): boolean {
  const questions = new Map(
    template.blocks.flatMap((b) => b.questions).map((q) => [q.key, q] as const),
  );
  const listed = new Map<string, string>(); // photo id -> question key
  for (const a of answers) {
    const q = questions.get(a.key);
    if (q?.type !== "photo" || a.product != null || !Array.isArray(a.value)) continue;
    for (const id of a.value as string[]) {
      // One photo in two answers: it cannot belong to both questions.
      if (listed.has(id)) return false;
      listed.set(id, a.key);
    }
  }
  const seen = new Set<string>();
  for (const p of photos) {
    const q = questions.get(p.question_key);
    if (seen.has(p.id) || q?.type !== "photo" || listed.get(p.id) !== p.question_key) return false;
    if (p.source === "gallery" && q.allow_gallery !== true) return false;
    seen.add(p.id);
  }
  return seen.size === listed.size;
}
