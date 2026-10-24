import { z } from "zod";
import {
  type PhotoIssue,
  type RecognitionRequest,
  type RecognitionResponse,
  type ShelfRecognitionResult,
  shelfRecognitionJsonSchema,
} from "./generated/shelf-recognition.ts";

// Shelf recognition (RFC-6, ADR-0113): the contract between the worker and a recognition provider.
// Zod schemas are built from contracts/shelf-recognition.schema.json itself. A provider is not
// trusted: its answer is checked against the schema, then matched to the brands of the request
// here, so a provider never adds a brand of its own spelling to the reports.

const definition = (name: keyof typeof shelfRecognitionJsonSchema.$defs) =>
  z.fromJSONSchema({
    $ref: `#/$defs/${name}`,
    $defs: shelfRecognitionJsonSchema.$defs,
  } as unknown as z.core.JSONSchema.JSONSchema);

export const recognitionRequestSchema = definition(
  "RecognitionRequest",
) as z.ZodType<RecognitionRequest>;
export const recognitionResponseSchema = definition(
  "RecognitionResponse",
) as z.ZodType<RecognitionResponse>;
export const shelfRecognitionResultSchema = definition(
  "ShelfRecognitionResult",
) as z.ZodType<ShelfRecognitionResult>;

/** Photos of one request (RFC-6: «обычно 1–3 снимка»); the worker marks the rest `not_sent`. */
export const MAX_REQUEST_PHOTOS = 10;

/** Status of a question in a visit that a provider counted (RFC-6 «Метрика»). */
export type RecognitionStatus = RecognitionResponse["status"];

/**
 * How brands are compared: Unicode-normalized, case-insensitive, without spaces, dashes, dots and
 * apostrophes — «Coca-Cola», «coca cola» and «COCA‑COLA» are one brand.
 */
export function brandKey(brand: string): string {
  return brand
    .normalize("NFKC")
    .toLocaleLowerCase("en")
    .replace(/[\s\p{Pd}_.'’`]+/gu, "");
}

/** Photos of the question that were not sent, with the reason (`not_uploaded`, `file_missing`, `not_sent`). */
export type SkippedPhoto = {
  photo_id: string;
  issue: Extract<PhotoIssue, `not_${string}` | "file_missing">;
};

export interface NormalizedRecognition {
  status: RecognitionStatus;
  result: ShelfRecognitionResult;
}

/**
 * The stored result of a question from a provider's answer (ADR-0113 п. 3):
 * - every own and competitor brand of the request, in its spelling and order, also with 0 facings;
 *   an own brand wins when the rule names it as a competitor too;
 * - facings of a brand outside the request go to «other», repeated brands add up;
 * - photos of the request keep the provider's usability (a photo it left out is usable), photos
 *   not sent follow as unusable, photos the request did not have are ignored;
 * - status: `bad_photo` when no photo is usable, `partial` when some is not, else the provider's.
 */
export function normalizeRecognition(
  request: RecognitionRequest,
  response: RecognitionResponse,
  skipped: readonly SkippedPhoto[] = [],
): NormalizedRecognition {
  const brands: ShelfRecognitionResult["brands"] = [];
  const byKey = new Map<string, ShelfRecognitionResult["brands"][number]>();
  for (const [kind, names] of [
    ["own", request.own_brands],
    ["competitor", request.competitor_brands],
  ] as const) {
    for (const brand of names) {
      const key = brandKey(brand);
      if (byKey.has(key)) continue;
      const entry = { brand, kind, facings: 0 };
      byKey.set(key, entry);
      brands.push(entry);
    }
  }
  let other = response.other_facings;
  for (const { brand, facings } of response.brands) {
    const entry = byKey.get(brandKey(brand));
    if (entry) entry.facings += facings;
    else other += facings;
  }
  const reported = new Map(response.photos.map((p) => [p.photo_id, p]));
  const photos: ShelfRecognitionResult["photos"] = request.photos.map(({ photo_id }) => {
    const p = reported.get(photo_id);
    return { photo_id, usable: p?.usable ?? true, issues: p?.issues ?? [] };
  });
  for (const { photo_id, issue } of skipped)
    photos.push({ photo_id, usable: false, issues: [issue] });
  const usable = photos.filter((p) => p.usable).length;
  const status: RecognitionStatus =
    response.status === "bad_photo" || usable === 0
      ? "bad_photo"
      : usable < photos.length
        ? "partial"
        : response.status;
  const total = brands.reduce((n, b) => n + b.facings, other);
  return { status, result: { brands, other_facings: other, total_facings: total, photos } };
}

/** A provider's answer checked against the contract; issues name the path, never the values. */
export function parseRecognitionResponse(
  input: unknown,
): { ok: true; response: RecognitionResponse } | { ok: false; issues: string[] } {
  const parsed = recognitionResponseSchema.safeParse(input);
  if (parsed.success) return { ok: true, response: parsed.data };
  return {
    ok: false,
    issues: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`),
  };
}
