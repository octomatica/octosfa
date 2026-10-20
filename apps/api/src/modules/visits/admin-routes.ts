// HTTP of `visits` under the admin prefix (`/api/admin/v1`): the visits of a project and the card
// of a visit (task 1.11).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { AdminFailure, CardPhoto, VisitCard, VisitListItem, VisitsAdmin } from "./admin.ts";

const FAILURES: Record<AdminFailure, [status: number, error: string, message: string]> = {
  not_found: [404, "Not Found", "Not found"],
  forbidden: [
    403,
    "Forbidden",
    "Only Platform admin and the Project admin see the visits of the project",
  ],
  invalid_cursor: [400, "Bad Request", "querystring/cursor Not a cursor of this list"],
};

function sendFailure(reply: FastifyReply, reason: AdminFailure) {
  const [status, error, message] = FAILURES[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const ProjectParams = z.object({ projectId: z.uuid() });
const VisitParams = ProjectParams.extend({ visitId: z.uuid() });

const VisitListQuery = z
  .object({
    /** Local date of the outlet (ADR-0003), inclusive. */
    from: z.iso.date().optional(),
    to: z.iso.date().optional().meta({
      description: "Local date of the outlet, inclusive; not before `from`, otherwise 400",
    }),
    /** Author of the visit (a field worker or supervisor of the project). */
    user_id: z.uuid().optional(),
    /** `next_cursor` of the previous page; the filters must stay the same. */
    cursor: z.string().min(1).max(500).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  // ISO dates compare as strings.
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    path: ["to"],
    message: "Must not be before from",
  });

const VisitAuthor = z.object({ id: z.uuid(), name: z.string() }).meta({ id: "VisitAuthor" });

const VisitOutlet = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    /** IANA time zone of the outlet: local times and the local date of its visits. */
    timezone: z.string(),
  })
  .meta({ id: "VisitOutlet" });

const VisitLocation = z
  .object({
    latitude: z.number(),
    longitude: z.number(),
    /** Accuracy reported by the device, metres. */
    accuracy_m: z.number().nullable(),
  })
  .meta({ id: "VisitLocation" });

const VisitSummary = z
  .object({
    id: z.uuid(),
    /** Local date of the outlet at the start (ADR-0003). */
    local_date: z.iso.date(),
    status: z.enum(["in_progress", "completed", "cancelled"]),
    started_at: z.iso.datetime(),
    finished_at: z.iso.datetime().nullable(),
    /** `null` — the visit started without coordinates. */
    start: VisitLocation.nullable(),
    /** `null` — finished without coordinates (or not finished). */
    finish: VisitLocation.nullable(),
    outlet: VisitOutlet,
    author: VisitAuthor,
  })
  .meta({ id: "VisitSummary" });

const VisitPage = z
  .object({
    /** Newest local date first, then by start time. */
    visits: z.array(VisitSummary),
    /** Pass as `cursor` for the next page; `null` — this is the last page. */
    next_cursor: z.string().nullable(),
  })
  .meta({ id: "VisitPage" });

const VisitQuestionOption = z
  .object({ key: z.string(), label: z.string() })
  .meta({ id: "VisitQuestionOption" });

const VisitQuestion = z
  .object({
    key: z.string(),
    label: z.string(),
    type: z.string(),
    /** Unit of a `number` question. */
    unit: z.string().optional(),
    /** Options of a `select` or `multiselect` question: answers are option keys. */
    options: z.array(VisitQuestionOption).optional(),
  })
  .meta({ id: "VisitQuestion" });

const VisitProduct = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    /**
     * Attributes of the SKU in the visit's snapshot, as the device sent them (ADR-0027 п. 1):
     * only those the conditions read. `null` — the SKU is not in the snapshot.
     */
    attrs: z.record(z.string(), z.string()).nullable(),
  })
  .meta({ id: "VisitProduct" });

const VisitSentContext = z
  .object({
    /** Attributes of the outlet the device evaluated conditions by (only those they read). */
    outlet: z.record(z.string(), z.string()),
  })
  .meta({ id: "VisitSentContext" });

const VisitBlock = z
  .object({
    key: z.string(),
    title: z.string(),
    repeat: z.enum(["single", "per_product"]),
    /**
     * Rows of a `per_product` block: the SKU of the visit's snapshot in display order, then SKU
     * answered outside it; `[]` for a `single` block (task 2.14).
     */
    products: z.array(VisitProduct),
    questions: z.array(VisitQuestion),
  })
  .meta({ id: "VisitBlock" });

const VisitTemplate = z
  .object({ key: z.string(), title: z.string(), blocks: z.array(VisitBlock) })
  .meta({ id: "VisitTemplate" });

const VisitAnswer = z
  .object({
    question_key: z.string(),
    /** SKU of a `per_product` block; `null` — a `single` block. */
    product_id: z.uuid().nullable(),
    /** In the format of the question type (RFC-2): `boolean` — true/false, `photo` — photo ids. */
    value: z.unknown(),
  })
  .meta({ id: "VisitAnswer" });

const VisitPhoto = z
  .object({
    id: z.uuid(),
    question_key: z.string(),
    /** SKU of the answer the photo is in; `null` — a `single` block. */
    product_id: z.uuid().nullable(),
    /** When the photo was taken; for a gallery photo — its date of shooting (RFC-4 «Фото»). */
    taken_at: z.iso.datetime(),
    source: z.enum(["camera", "gallery"]),
    location: VisitLocation.nullable(),
    /** `pending` — the device has not uploaded the file yet. */
    status: z.enum(["uploaded", "pending"]),
    uploaded_at: z.iso.datetime().nullable(),
    size_bytes: z.number().int().nullable(),
    /** Presigned GET of an uploaded photo; `null` while pending or when storage is not configured. */
    url: z.string().nullable(),
    url_expires_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "VisitPhoto" });

const VisitDetailBody = VisitSummary.extend({
  config_version: z.number().int(),
  /** Template of the config version the visit was filled by; `null` if it cannot be found. */
  template: VisitTemplate.nullable(),
  /** ISO 4217 code of the money answers (RFC-2); `null` if the config version cannot be read. */
  currency: z.string().nullable(),
  /** ADR-0027: the context the visit came with; `null` — none (builds of slice 1). */
  context: VisitSentContext.nullable(),
  revision: z.number().int(),
  /** Device clock when the visit was sent, and when the server received it (RFC-1 «Время»). */
  device_time: z.iso.datetime(),
  received_at: z.iso.datetime(),
  answers: z.array(VisitAnswer),
  photos: z.array(VisitPhoto),
}).meta({ id: "VisitDetail" });

const location = (latitude: number | null, longitude: number | null, accuracyM: number | null) =>
  latitude === null || longitude === null ? null : { latitude, longitude, accuracy_m: accuracyM };

const summaryBody = (v: VisitListItem) => ({
  id: v.id,
  local_date: v.localDate,
  status: v.status,
  started_at: v.startedAt.toISOString(),
  finished_at: v.finishedAt?.toISOString() ?? null,
  start: location(v.startedLatitude, v.startedLongitude, v.startedAccuracyM),
  finish: location(v.finishedLatitude, v.finishedLongitude, v.finishedAccuracyM),
  outlet: {
    id: v.outlet.id,
    external_code: v.outlet.externalCode,
    name: v.outlet.name,
    address: v.outlet.address,
    city: v.outlet.city,
    timezone: v.outlet.timezone,
  },
  author: v.author,
});

const photoBody = (p: CardPhoto) => ({
  id: p.id,
  question_key: p.questionKey,
  product_id: p.productId,
  taken_at: p.takenAt.toISOString(),
  source: p.source,
  location: location(p.latitude, p.longitude, p.accuracyM),
  status: p.uploadStatus,
  uploaded_at: p.uploadedAt?.toISOString() ?? null,
  size_bytes: p.sizeBytes,
  url: p.link?.url ?? null,
  url_expires_at: p.link?.expiresAt.toISOString() ?? null,
});

const detailBody = (v: VisitCard) => ({
  ...summaryBody(v),
  config_version: v.configVersion,
  template: v.template
    ? {
        ...v.template,
        blocks: v.template.blocks.map((b) => ({
          ...b,
          products: b.products.map((p) => ({
            id: p.id,
            external_code: p.externalCode,
            name: p.name,
            attrs: p.attrs ?? null,
          })),
        })),
      }
    : null,
  currency: v.currency ?? null,
  context: v.sentContext ?? null,
  revision: v.revision,
  device_time: v.deviceTime.toISOString(),
  received_at: v.receivedAt.toISOString(),
  answers: v.answers.map((a) => ({
    question_key: a.questionKey,
    product_id: a.productId,
    value: a.value,
  })),
  photos: v.photos.map(photoBody),
});

const refusals = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
};

export function adminRoutes(admin: VisitsAdmin, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/projects/:projectId/visits",
      {
        preHandler: signedIn,
        schema: {
          summary: "Visits of a project, page by page (Platform admin, Project admin)",
          description:
            "Filters by the local date of the outlet (ADR-0003) and by author. Newest first; `next_cursor` continues the list with the same filters.",
          params: ProjectParams,
          querystring: VisitListQuery,
          response: { 200: VisitPage, ...refusals },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await admin.list(currentUser(request), request.params.projectId, {
          from: q.from,
          to: q.to,
          userId: q.user_id,
          cursor: q.cursor,
          limit: q.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return {
          visits: result.value.visits.map(summaryBody),
          next_cursor: result.value.nextCursor,
        };
      },
    );

    app.get(
      "/projects/:projectId/visits/:visitId",
      {
        preHandler: signedIn,
        schema: {
          summary: "A visit with its answers by blocks and photos (presigned GET links)",
          params: VisitParams,
          response: { 200: VisitDetailBody, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, visitId } = request.params;
        const result = await admin.get(currentUser(request), projectId, visitId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return detailBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/visit-authors",
      {
        preHandler: signedIn,
        schema: {
          summary: "Field workers and supervisors of a project: the author filter of the visits",
          params: ProjectParams,
          response: { 200: z.array(VisitAuthor), ...refusals },
        },
      },
      async (request, reply) => {
        const result = await admin.listAuthors(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return result.value;
      },
    );
  };
}
