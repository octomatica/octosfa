// HTTP of `visits` under the admin prefix (`/api/admin/v1`): the visits of a project and the card
// of a visit (task 1.11), the journal of refused uploads (task 4.5). A supervisor sees those of
// their subtree (ADR-0053).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type {
  AdminFailure,
  CardPhoto,
  RejectionItem,
  VisitCard,
  VisitListItem,
  VisitsAdmin,
} from "./admin.ts";
import type { TaskPhoto } from "./repository.ts";
import { AnswerError } from "./routes.ts";
import type { DownloadUrl } from "./storage.ts";

const FAILURES = (
  m: Messages,
): Record<AdminFailure, [status: number, error: string, message: string]> => ({
  not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.common.notForRole],
  invalid_cursor: [400, "Bad Request", `querystring/cursor ${m.common.notCursor}`],
  hidden_filter: [400, "Bad Request", `querystring/user_id: ${m.common.namesHidden}`],
});

function sendFailure(reply: FastifyReply, reason: AdminFailure) {
  const [status, error, message] = FAILURES(messages())[reason];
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
    status: z.enum(["in_progress", "completed", "cancelled"]).optional(),
    planned: z
      .enum(["true", "false"])
      .optional()
      .meta({ description: "`true` — only visits of the plan, `false` — only unplanned ones" }),
    /** `next_cursor` of the previous page; the filters must stay the same. */
    cursor: z.string().min(1).max(500).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  // ISO dates compare as strings.
  .refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
    path: ["to"],
    error: () => messages().common.toBeforeFrom,
  });

const RejectionListQuery = z.object({
  /** Employee who sent the refused upload. */
  user_id: z.uuid().optional(),
  /** `next_cursor` of the previous page; the filter must stay the same. */
  cursor: z.string().min(1).max(500).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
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
    /** Linked to a planned visit of the same employee, outlet and date (ADR-0036 п. 1). */
    planned: z.boolean(),
    /** By the device's monotonic clock; `null` — app builds before slice 3. */
    duration_seconds: z.number().int().nullable(),
    /**
     * Against `min_minutes`/`max_minutes` of the visit's template (ADR-0040 п. 4); `null` — within
     * them, no limits or no duration.
     */
    duration_flag: z.enum(["short", "long"]).nullable(),
    /** Start farther from the outlet than its radius (ADR-0040 п. 5); `null` — no coordinates. */
    outside_geofence: z.boolean().nullable(),
    /** When the server accepted the latest correction; `null` — never corrected. */
    corrected_at: z.iso.datetime().nullable(),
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
  .object({
    key: z.string(),
    title: z.string(),
    /** RFC-2 `duration` of the template: bounds of `duration_flag`; `null` — no bound. */
    min_minutes: z.number().nullable(),
    max_minutes: z.number().nullable(),
    blocks: z.array(VisitBlock),
  })
  .meta({ id: "VisitTemplate" });

const VisitCancelReason = z
  .object({ key: z.string(), name: z.string() })
  .meta({ id: "VisitCancelReason" });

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
    /**
     * Presigned GET of an uploaded photo; `null` while pending, after deletion by retention or when
     * storage is not configured.
     */
    url: z.string().nullable(),
    url_expires_at: z.iso.datetime().nullable(),
    /** The file was deleted by the project's photo retention (ADR-0086); `null` — not deleted. */
    deleted_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "VisitPhoto" });

/** A photo of a task result (ADR-0055 п. 3): camera only, no question or SKU. */
export const TaskResultPhoto = z
  .object({
    id: z.uuid(),
    taken_at: z.iso.datetime(),
    source: z.enum(["camera", "gallery"]),
    location: VisitLocation.nullable(),
    /** `pending` — the device has not uploaded the file yet. */
    status: z.enum(["uploaded", "pending"]),
    uploaded_at: z.iso.datetime().nullable(),
    size_bytes: z.number().int().nullable(),
    /**
     * Presigned GET of an uploaded photo; `null` while pending, after deletion by retention or when
     * storage is not configured.
     */
    url: z.string().nullable(),
    url_expires_at: z.iso.datetime().nullable(),
    /** The file was deleted by the project's photo retention (ADR-0086); `null` — not deleted. */
    deleted_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "TaskResultPhoto" });

const VisitTaskResultTask = z
  .object({
    id: z.uuid(),
    description: z.string(),
    /** Last day of the task in the project's time zone. */
    due_date: z.iso.date(),
    photo_required: z.boolean(),
  })
  .meta({ id: "AdminVisitTaskResultTask" });

const VisitTaskResult = z
  .object({
    /** `null` — not expected: a result refers to a task of the project. */
    task: VisitTaskResultTask.nullable(),
    task_id: z.uuid(),
    /** «Done» as the employee marked it; a result without it carries only a comment. */
    done: z.boolean(),
    comment: z.string().nullable(),
    photos: z.array(TaskResultPhoto),
  })
  .meta({ id: "AdminVisitTaskResult" });

const VisitOrderRef = z
  .object({
    id: z.uuid(),
    /** Number of the order in the project. */
    number: z.number().int(),
  })
  .meta({ id: "VisitOrderRef" });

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
  /** `device_time − received_at` of the first reception, seconds. */
  clock_skew_seconds: z.number().int(),
  /** The skew is over 10 minutes (RFC-1 «Время», ADR-0040 п. 7). */
  clock_skew_flagged: z.boolean(),
  /** From the start to the outlet, metres (ADR-0040 п. 5); `null` — no coordinates. */
  distance_m: z.number().int().nullable(),
  /** Reason of a cancelled visit with its current name; `null` — not cancelled. */
  cancel_reason: VisitCancelReason.nullable(),
  cancel_comment: z.string().nullable(),
  /** When the visit was cancelled, by the device clock; `null` — not cancelled. */
  cancelled_at: z.iso.datetime().nullable(),
  answers: z.array(VisitAnswer),
  photos: z.array(VisitPhoto),
  /** Results of the tasks of the outlet the visit did (task 4.9, ADR-0057 п. 4), in order received. */
  task_results: z.array(VisitTaskResult),
  /**
   * Orders made in this visit (`visit_id` of the order, task O.16, spec §15 «заказ оформлен»), by
   * number; empty — none. An order and its visit are accepted in any order (scenario O-7).
   */
  orders: z.array(VisitOrderRef),
}).meta({ id: "VisitDetail" });

const RejectionOutlet = z
  .object({ id: z.uuid(), external_code: z.string(), name: z.string() })
  .meta({ id: "VisitRejectionOutlet" });

const VisitRejection = z
  .object({
    id: z.uuid(),
    visit_id: z.uuid(),
    /**
     * The project has a visit with this id: a refused correction of an accepted visit, or a later
     * upload that passed. Its card opens by `visit_id`.
     */
    visit_accepted: z.boolean(),
    author: VisitAuthor,
    /** As sent; `null` — the body was not by the schema (400). */
    outlet_id: z.uuid().nullable(),
    /** The outlet of the project; `null` — none sent or not one of the project (`unknown_outlet`). */
    outlet: RejectionOutlet.nullable(),
    /** As sent; `null` — the body was not by the schema (400). */
    revision: z.number().int().nullable(),
    /** 400, 409 or 422. */
    http_status: z.number().int(),
    /** `code` of `VisitRejected`, or `bad_request` for a body not by the schema. */
    code: z.string(),
    /** Violations of the answer validator (ADR-0016), with `invalid_answers` only. */
    errors: z.array(AnswerError).nullable(),
    /** Validator message with field paths, with `bad_request` only. */
    message: z.string().nullable(),
    /** Device clock of the upload; `null` — not sent or not readable. */
    device_time: z.iso.datetime().nullable(),
    received_at: z.iso.datetime(),
  })
  .meta({ id: "VisitRejection" });

const VisitRejectionPage = z
  .object({
    /** Newest reception first. */
    rejections: z.array(VisitRejection),
    /** Pass as `cursor` for the next page; `null` — this is the last page. */
    next_cursor: z.string().nullable(),
  })
  .meta({ id: "VisitRejectionPage" });

const rejectionBody = (r: RejectionItem) => ({
  id: r.id,
  visit_id: r.visitId,
  visit_accepted: r.visitAccepted,
  author: r.author,
  outlet_id: r.outletId,
  outlet: r.outlet
    ? { id: r.outlet.id, external_code: r.outlet.externalCode, name: r.outlet.name }
    : null,
  revision: r.revision,
  http_status: r.statusCode,
  code: r.code,
  errors: r.errors ?? null,
  message: r.message ?? null,
  device_time: r.deviceTime?.toISOString() ?? null,
  received_at: r.receivedAt.toISOString(),
});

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
  planned: v.visitPlanId !== null,
  duration_seconds: v.durationSeconds,
  duration_flag: v.durationFlag,
  outside_geofence: v.outsideGeofence,
  corrected_at: v.correctedAt?.toISOString() ?? null,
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
  deleted_at: p.deletedAt?.toISOString() ?? null,
});

/** A task photo with its presigned GET (`undefined` — pending or no storage). */
export const taskPhotoBody = (p: TaskPhoto, link: DownloadUrl | undefined) => ({
  id: p.id,
  taken_at: p.takenAt.toISOString(),
  source: p.source,
  location: location(p.latitude, p.longitude, p.accuracyM),
  status: p.uploadStatus,
  uploaded_at: p.uploadedAt?.toISOString() ?? null,
  size_bytes: p.sizeBytes,
  url: link?.url ?? null,
  url_expires_at: link?.expiresAt.toISOString() ?? null,
  deleted_at: p.deletedAt?.toISOString() ?? null,
});

const detailBody = (v: VisitCard) => ({
  ...summaryBody(v),
  config_version: v.configVersion,
  template: v.template
    ? {
        key: v.template.key,
        title: v.template.title,
        min_minutes: v.template.duration.minMinutes ?? null,
        max_minutes: v.template.duration.maxMinutes ?? null,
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
  clock_skew_seconds: v.clockSkewSeconds,
  clock_skew_flagged: v.clockSkewFlagged,
  distance_m: v.distanceM,
  cancel_reason: v.cancelReason ?? null,
  cancel_comment: v.cancelComment,
  cancelled_at: v.cancelledAt?.toISOString() ?? null,
  answers: v.answers.map((a) => ({
    question_key: a.questionKey,
    product_id: a.productId,
    value: a.value,
  })),
  photos: v.photos.map(photoBody),
  orders: v.orders.map((o) => ({ id: o.id, number: o.number })),
  task_results: v.taskResults.map((r) => ({
    task: r.task
      ? {
          id: r.task.id,
          description: r.task.description,
          due_date: r.task.dueDate,
          photo_required: r.task.photoRequired,
        }
      : null,
    task_id: r.taskId,
    done: r.done,
    comment: r.comment,
    photos: r.photos.map((p) => taskPhotoBody(p, p.link)),
  })),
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
          summary: "Visits of a project, page by page",
          description:
            "Filters by the local date of the outlet (ADR-0003), author, status and plan. Newest first; `next_cursor` continues the list with the same filters. A supervisor sees the visits of their subtree (ADR-0053); an author outside it — an empty list. The observer sees every visit; if the project hides staff names, authors are «Staff member» and `user_id` is refused with 400 (ADR-0074).",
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
          status: q.status,
          planned: q.planned === undefined ? undefined : q.planned === "true",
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
          description:
            "A visit outside the subtree of a supervisor — 404 (ADR-0053). The observer sees every visit, the author as «Staff member» if the project hides staff names (ADR-0074).",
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
          description:
            "For a supervisor — those of their subtree (ADR-0053); the observer of a project that hides staff names — 403 (ADR-0074).",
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

    app.get(
      "/projects/:projectId/visit-rejections",
      {
        preHandler: signedIn,
        schema: {
          summary: "Refused visit uploads of a project, page by page (ADR-0040 п. 9)",
          description:
            "Platform admin and Project admin — the whole project, a supervisor — their subtree (ADR-0053), the observer — 403 (ADR-0074). Newest reception first; `next_cursor` continues the list with the same filter.",
          params: ProjectParams,
          querystring: RejectionListQuery,
          response: { 200: VisitRejectionPage, ...refusals },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await admin.rejections(currentUser(request), request.params.projectId, {
          userId: q.user_id,
          cursor: q.cursor,
          limit: q.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return {
          rejections: result.value.rejections.map(rejectionBody),
          next_cursor: result.value.nextCursor,
        };
      },
    );
  };
}
