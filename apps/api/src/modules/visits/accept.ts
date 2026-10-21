// Pure parts of visit acceptance (RFC-1 «Синхронизация вверх», ADR-0017, ADR-0027): normalisation
// and the content hash, the local date of the outlet, the photo key, the check of the visit
// context and the photo ↔ answer check.
import { createHash } from "node:crypto";
import {
  type Answer,
  type AnswerError,
  isNoAnswer,
  type Product,
  type Template,
} from "@sfa/config";

/** Attribute values by name as the device saw them (ADR-0027 п. 1). */
export type ContextAttributes = Record<string, string>;

/** `context` of the visit body (ADR-0027 п. 1): what the device evaluated conditions by. */
export interface VisitContextInput {
  outlet?: ContextAttributes | null | undefined;
  snapshots?:
    | {
        block: string;
        products: { id: string; attrs?: ContextAttributes | null | undefined }[];
      }[]
    | null
    | undefined;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A UUID in lower case; any other value as is. */
const lowerUuid = <V>(v: V): V =>
  typeof v === "string" && uuid.test(v) ? (v.toLowerCase() as V) : v;

/**
 * ADR-0017 п. 3, ADR-0027 п. 3: the identifiers of the body in lower case (RFC 9562: UUIDs compare
 * case-insensitively) — the outlet, the photos, the photo ids listed in the answers of photo
 * questions, the SKU of answers and of the snapshots. Other strings, answer values among them, stay
 * as sent. A `context: null` is dropped: a visit without context hashes as before ADR-0027.
 */
export function lowerIds<
  T extends {
    outlet_id: string;
    answers: readonly Answer[];
    photos: readonly { id: string; task_id?: string | null | undefined }[];
    context?: VisitContextInput | null | undefined;
    task_results?: readonly { task_id: string }[] | null | undefined;
  },
>(body: T): T {
  const photoIds = new Set(body.photos.map((p) => p.id.toLowerCase()));
  // An element of an answer value is a photo id when the photo metadata names it; any other
  // string (a choice, a text) is not an identifier.
  const lowerPhotoId = (v: unknown) =>
    typeof v === "string" && photoIds.has(v.toLowerCase()) ? v.toLowerCase() : v;
  const { context, task_results: results, ...all } = body;
  // ADR-0040 п. 1: a null of the fields added in slice 3 is the same as their absence.
  const rest = Object.fromEntries(
    Object.entries(all).filter(([k, v]) => v !== null || !NULL_AS_ABSENT.has(k)),
  );
  const snapshots = context?.snapshots?.map((s) => ({
    ...s,
    products: s.products.map((p) => ({ ...p, id: p.id.toLowerCase() })),
  }));
  return {
    ...rest,
    outlet_id: body.outlet_id.toLowerCase(),
    answers: body.answers.map((a) => {
      const sku = a.product == null ? a : { ...a, product: lowerUuid(a.product) };
      return Array.isArray(a.value) ? { ...sku, value: a.value.map(lowerPhotoId) } : sku;
    }),
    // ADR-0055 п. 1: a null `question_key` or `task_id` of a photo is the same as its absence.
    photos: body.photos.map((p) => {
      const photo = Object.fromEntries(
        Object.entries(p).filter(([k, v]) => v !== null || !PHOTO_NULL_AS_ABSENT.has(k)),
      ) as typeof p;
      return {
        ...photo,
        id: p.id.toLowerCase(),
        ...(p.task_id == null ? {} : { task_id: p.task_id.toLowerCase() }),
      };
    }),
    // ADR-0055 п. 1: no results (`null` or `[]`) — the body of a build before slice 4.
    ...(results == null || results.length === 0
      ? {}
      : { task_results: results.map((r) => ({ ...r, task_id: r.task_id.toLowerCase() })) }),
    ...(context == null
      ? {}
      : { context: snapshots === undefined ? context : { ...context, snapshots } }),
  } as unknown as T;
}

/** Fields of the body whose `null` is dropped before hashing (ADR-0040 п. 1). */
const NULL_AS_ABSENT = new Set([
  "status",
  "finished_at",
  "cancel_reason",
  "cancel_comment",
  "cancelled_at",
  "corrected_at",
  "duration_seconds",
]);

/** Fields of a photo whose `null` is dropped before hashing (ADR-0055 п. 1). */
const PHOTO_NULL_AS_ABSENT = new Set(["question_key", "task_id"]);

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

/** SKU of the snapshots of a context, each once, for the check of their project. */
export const snapshotProductIds = (context: VisitContextInput | null | undefined): string[] => [
  ...new Set((context?.snapshots ?? []).flatMap((s) => s.products.map((p) => p.id))),
];

/** What the answers of a visit are validated against (`AnswerContext` of `@sfa/config`). */
export interface CheckedContext {
  outlet: ContextAttributes;
  snapshots: Record<string, Product[]>;
}

/**
 * ADR-0027 п. 2: the snapshots of the context against the template and the SKU of the project, in
 * the codes of the answer validator. Errors — in the order of the snapshots, then the per_product
 * blocks of the template without a snapshot; none — the context to validate the answers by.
 * `existing` — SKU of the project among {@link snapshotProductIds}.
 */
export function checkContext(
  template: Template,
  context: VisitContextInput | null | undefined,
  existing: ReadonlySet<string>,
): { ok: true; context: CheckedContext } | { ok: false; errors: AnswerError[] } {
  const perProduct = new Set(
    template.blocks.filter((b) => b.repeat.mode === "per_product").map((b) => b.key),
  );
  const errors: AnswerError[] = [];
  const snapshots: Record<string, Product[]> = {};
  for (const s of context?.snapshots ?? []) {
    if (!perProduct.has(s.block)) {
      errors.push({ key: s.block, code: "unknown_key" });
      continue;
    }
    // A second snapshot of the same block: which one did the device use?
    if (Object.hasOwn(snapshots, s.block)) {
      errors.push({ key: s.block, code: "duplicate" });
      continue;
    }
    const products: Product[] = [];
    const seen = new Set<string>();
    for (const p of s.products) {
      if (seen.has(p.id)) errors.push({ key: s.block, product: p.id, code: "duplicate" });
      else if (!existing.has(p.id)) {
        errors.push({ key: s.block, product: p.id, code: "unknown_product" });
      } else products.push({ id: p.id, attrs: p.attrs ?? {} });
      seen.add(p.id);
    }
    snapshots[s.block] = products;
  }
  for (const block of perProduct) {
    if (!Object.hasOwn(snapshots, block)) {
      errors.push({ key: block, code: "unknown_product" });
    }
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, context: { outlet: context?.outlet ?? {}, snapshots } };
}

/**
 * The answers a visit stores: the cleaned list of the validator (`withoutHidden`, ADR-0025 п. 4)
 * without «no answer» — an empty list (photo, multiselect) or an empty text (ADR-0016, ADR-0025
 * п. 3), by `isNoAnswer` of `@sfa/config`.
 */
export function storedAnswers(template: Template, cleaned: readonly Answer[]): Answer[] {
  const questions = new Map(
    template.blocks.flatMap((b) => b.questions).map((q) => [q.key, q] as const),
  );
  return cleaned.filter((a) => {
    const q = questions.get(a.key);
    return q === undefined || !isNoAnswer(q, a.value);
  });
}

export interface PhotoMetadata {
  id: string;
  question_key: string;
  source: "camera" | "gallery";
}

/**
 * ADR-0017 п. 5 `invalid_photos`, ADR-0027 п. 5: the photo metadata and the answers of photo
 * questions name the same photos. Every metadata entry has a unique id, a photo question of the
 * template and an answer of that question that lists it; every photo of such an answer has
 * metadata; a gallery photo needs `allow_gallery`; one photo is in one answer only, whatever its
 * SKU. Runs on the stored answers after `validateAnswers` found no errors, so the answers of photo
 * questions are arrays of distinct UUIDs. Returns the SKU of the answer of each photo (`null` in a
 * single block), or `undefined` when they do not match.
 */
export function photoProducts(
  template: Template,
  answers: readonly Answer[],
  photos: readonly PhotoMetadata[],
): Map<string, string | null> | undefined {
  const questions = new Map(
    template.blocks.flatMap((b) => b.questions).map((q) => [q.key, q] as const),
  );
  const listed = new Map<string, { key: string; product: string | null }>(); // by photo id
  for (const a of answers) {
    const q = questions.get(a.key);
    if (q?.type !== "photo" || !Array.isArray(a.value)) continue;
    for (const id of a.value as string[]) {
      // One photo in two answers: it cannot belong to both questions or both SKU.
      if (listed.has(id)) return undefined;
      listed.set(id, { key: a.key, product: a.product ?? null });
    }
  }
  const products = new Map<string, string | null>();
  for (const p of photos) {
    const q = questions.get(p.question_key);
    const owner = listed.get(p.id);
    if (products.has(p.id) || q?.type !== "photo" || owner?.key !== p.question_key) {
      return undefined;
    }
    if (p.source === "gallery" && q.allow_gallery !== true) return undefined;
    products.set(p.id, owner.product);
  }
  return products.size === listed.size ? products : undefined;
}

/** Geofence radius when neither the outlet nor the template has one (ADR-0040 п. 5, Г3). */
export const DEFAULT_GEOFENCE_RADIUS_M = 150;

/** Mean Earth radius (IUGG), metres. */
const EARTH_RADIUS_M = 6_371_008.8;

export interface Point {
  latitude: number;
  longitude: number;
}

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.latitude - a.latitude) * rad;
  const dLon = (b.longitude - a.longitude) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * ADR-0040 п. 5: the distance of the visit start from the outlet in whole metres and whether it is
 * outside the geofence — radius of the outlet, else of the template, else 150 m. Both `null` without
 * the coordinates of the start or of the outlet.
 */
export function geofence(
  start: Point | null | undefined,
  outlet: { latitude: number | null; longitude: number | null; geofenceRadiusM: number | null },
  template: Pick<Template, "gps">,
): { distanceM: number | null; outsideGeofence: boolean | null } {
  if (!start || outlet.latitude === null || outlet.longitude === null) {
    return { distanceM: null, outsideGeofence: null };
  }
  const distanceM = Math.round(
    distanceMeters(start, { latitude: outlet.latitude, longitude: outlet.longitude }),
  );
  const radius = outlet.geofenceRadiusM ?? template.gps?.radius_m ?? DEFAULT_GEOFENCE_RADIUS_M;
  return { distanceM, outsideGeofence: distanceM > radius };
}

/**
 * ADR-0040 п. 4, RFC-2 `duration`: «short» below `min_minutes`, «long» above `max_minutes` of the
 * template of the visit's version; `null` within them or without a duration.
 */
export function durationFlag(
  template: Pick<Template, "duration">,
  seconds: number | null | undefined,
): "short" | "long" | null {
  if (seconds == null) return null;
  const { min_minutes: min, max_minutes: max } = template.duration ?? {};
  if (min !== undefined && seconds < min * 60) return "short";
  if (max !== undefined && seconds > max * 60) return "long";
  return null;
}

/** RFC-1 «Время»: a visit whose device clock was off by more than this is flagged. */
export const CLOCK_SKEW_LIMIT_SECONDS = 600;

/** ADR-0040 п. 7: the skew `device_time − received_at` of the visit exceeds the limit. */
export const clockSkewFlagged = (deviceTime: Date, receivedAt: Date): boolean =>
  Math.abs(deviceTime.getTime() - receivedAt.getTime()) > CLOCK_SKEW_LIMIT_SECONDS * 1000;

/**
 * ADR-0040 п. 3: when the correction was made by the server clock — the device time of the correction
 * moved by the skew of the device clock at sending.
 */
export const correctionTime = (correctedAt: Date, deviceTime: Date, receivedAt: Date): Date =>
  new Date(correctedAt.getTime() + (receivedAt.getTime() - deviceTime.getTime()));

/**
 * ADR-0040 п. 2: a cancelled visit carries the header only — revision 1, no answers, photos,
 * context, finish or correction time; no task results either (ADR-0055 п. 2).
 */
export function isHeaderOnly(body: {
  revision: number;
  answers: readonly unknown[];
  photos: readonly unknown[];
  context?: unknown;
  finished_at?: string | null | undefined;
  finish?: unknown;
  corrected_at?: string | null | undefined;
  task_results?: readonly unknown[] | null | undefined;
}): boolean {
  return (
    body.revision === 1 &&
    (body.task_results ?? []).length === 0 &&
    body.answers.length === 0 &&
    body.photos.length === 0 &&
    body.context == null &&
    body.finished_at == null &&
    body.finish == null &&
    body.corrected_at == null
  );
}

/** A task result of the visit body (ADR-0055 п. 1). */
export interface TaskResultInput {
  task_id: string;
  done: boolean;
  comment?: string | null | undefined;
}

/** At most this many photos of one task (В2). */
export const TASK_PHOTOS_LIMIT = 3;

/** What a result is checked against: the task as stored (`visitTasks.find` of `tasks`). */
export interface ResultTask {
  id: string;
  assigneeId: string;
  outletId: string;
  photoRequired: boolean;
}

/**
 * ADR-0055 п. 2: the task results of a visit by `userId` to `outletId` against the tasks found
 * among their ids and the photos of tasks (`task_id` of the photo metadata, camera only). Returns the refusal
 * code, or `undefined` when they pass. The status and the due date of a task are not checked.
 */
export function checkTaskResults(
  results: readonly TaskResultInput[],
  taskPhotos: readonly { task_id: string; source: "camera" | "gallery" }[],
  tasks: readonly ResultTask[],
  userId: string,
  outletId: string,
): "unknown_task" | "invalid_task_results" | undefined {
  const byId = new Map(tasks.map((t) => [t.id, t] as const));
  for (const r of results) {
    const task = byId.get(r.task_id);
    if (!task || task.assigneeId !== userId || task.outletId !== outletId) return "unknown_task";
  }
  // RFC-4 «Фото»: by default the camera of the app only; a task has no `allow_gallery`.
  if (taskPhotos.some((p) => p.source !== "camera")) return "invalid_task_results";
  const photos = new Map<string, number>();
  for (const p of taskPhotos) photos.set(p.task_id, (photos.get(p.task_id) ?? 0) + 1);
  const seen = new Set<string>();
  for (const r of results) {
    if (seen.has(r.task_id)) return "invalid_task_results";
    seen.add(r.task_id);
    const count = photos.get(r.task_id) ?? 0;
    if (count > TASK_PHOTOS_LIMIT) return "invalid_task_results";
    if (r.done && byId.get(r.task_id)?.photoRequired && count === 0) return "invalid_task_results";
  }
  // A photo of a task the body has no result of.
  for (const id of photos.keys()) if (!seen.has(id)) return "invalid_task_results";
  return undefined;
}

/**
 * ADR-0055 п. 4: when the visit started by the server clock — its device start moved by the skew
 * of the device clock at sending, as the correction time (ADR-0040 п. 3).
 */
export const serverStart = (startedAt: Date, deviceTime: Date, receivedAt: Date): Date =>
  correctionTime(startedAt, deviceTime, receivedAt);
