// HTTP of `visits` under the mobile prefix (`/api/mobile/v1`): visit and photo upload (RFC-1
// «Синхронизация вверх», «Фото») and the sync status of the user (task 3.13).

import { answerErrorSchema, answerSchema } from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import {
  DEVICE_TIME_HEADER,
  noteDeviceTime,
  optionalDeviceTime,
  requiredDeviceTime,
} from "../sync/index.ts";
import {
  type Failure,
  PHOTO_MAX_BYTES,
  type PhotoRejectionCode,
  SYNC_STATUS_REJECTIONS_LIMIT,
  SYNC_STATUS_WINDOW_DAYS,
  type VisitsService,
} from "./service.ts";
import type { RejectionCode, VisitUploads } from "./upload.ts";

const FAILURES: Record<Failure, [status: number, error: string, message: string]> = {
  forbidden: [403, "Forbidden", "No access to this project"],
  photo_not_found: [404, "Not Found", "No such photo of an accepted visit"],
  conflict: [409, "Conflict", "The photo is already uploaded with another size or SHA-256"],
  not_uploaded: [409, "Conflict", "The file is not in storage: upload it again"],
  size_mismatch: [409, "Conflict", "The stored file has another size: upload it again"],
  too_large: [
    422,
    "Unprocessable Entity",
    `The photo file is larger than ${PHOTO_MAX_BYTES / (1024 * 1024)} MB`,
  ],
  storage_unavailable: [503, "Service Unavailable", "Photo storage is not configured"],
};

/**
 * Codes of `PhotoRejected`. Closed: a new value in the enum of a response is breaking for oasdiff
 * (`response-property-enum-value-added`), a new refusal gets a response schema of its own, as
 * `too_large` (`PhotoTooLarge`, ADR-0020).
 */
const PHOTO_REJECTION_CODES = [
  "photo_not_found",
  "not_uploaded",
  "size_mismatch",
  "conflict",
] as const satisfies readonly PhotoRejectionCode[];

const PHOTO_CODES: readonly string[] = [...PHOTO_REJECTION_CODES, "too_large"];

const isPhotoRejection = (reason: Failure): reason is PhotoRejectionCode | "too_large" =>
  PHOTO_CODES.includes(reason);

/**
 * Sends the failure of a service result; the message never carries data of the request. Photo
 * refusals carry a machine `code` (ADR-0018), as the refusals of a visit do.
 */
function sendFailure(reply: FastifyReply, reason: Failure) {
  const [status, error, message] = FAILURES[reason];
  return reply.code(status).send({
    statusCode: status,
    error,
    message,
    ...(isPhotoRejection(reason) ? { code: reason } : {}),
  });
}

/**
 * 404 and 409 of a photo (ADR-0018): `not_uploaded` and `size_mismatch` — upload the file again
 * (new `upload-url`, PUT, `complete`), at most 5 times; `photo_not_found` and `conflict` — the photo
 * is rejected for good.
 */
const PhotoRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(PHOTO_REJECTION_CODES),
  })
  .meta({ id: "PhotoRejected" });

/**
 * 422 of a photo (ADR-0020): the file is larger than the limit — declared to `upload-url`, or
 * stored and then deleted by `complete`. Rejected for good: uploading again does not help.
 */
const PhotoTooLarge = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["too_large"]),
  })
  .meta({ id: "PhotoTooLarge" });

const isUuid = (v: unknown): v is string => typeof v === "string" && z.uuid().safeParse(v).success;

const PhotoParams = z.object({ projectId: z.uuid(), photoId: z.uuid() });
const VisitParams = z.object({ projectId: z.uuid(), visitId: z.uuid() });

/** RFC-1 «Время», ADR-0017 п. 6: the device clock at sending, required here. */
const VisitHeaders = z.object({ [DEVICE_TIME_HEADER]: requiredDeviceTime() });

/** The answer contract of contracts/visit-answers.schema.json (ADR-0017), not redefined here. */
const Answer = answerSchema.meta({ id: "Answer" });
export const AnswerError = answerErrorSchema.meta({ id: "AnswerError" });

const Location = z
  .object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    /** Accuracy reported by the device, metres. */
    accuracy_m: z.number().min(0).nullish(),
  })
  .meta({ id: "Location" });

const PhotoMetadata = z
  .object({
    /** Generated on the device; the file is uploaded later by `upload-url`. */
    id: z.uuid(),
    question_key: z.string().min(1).max(200),
    taken_at: z.iso.datetime({ offset: true }),
    /** Where the photo was taken; a gallery photo comes without it (ADR-0027 п. 6). */
    location: Location.nullish(),
    source: z.enum(["camera", "gallery"]),
  })
  .meta({ id: "PhotoMetadata" });

/**
 * Attribute values by name as the device saw them at the visit start (ADR-0027 п. 1): only those
 * the conditions of the template read; a missing one has no value.
 */
const ContextAttributes = z.record(z.string(), z.string().max(2000));

const VisitSnapshotProduct = z
  .object({
    /** `id` of the SKU, as the pull gives it. */
    id: z.uuid(),
    /** Attributes of the SKU (`brand`, `category`, imported ones) the conditions read. */
    attrs: ContextAttributes.nullish(),
  })
  .meta({ id: "VisitSnapshotProduct" });

const VisitSnapshot = z
  .object({
    /** Key of a per_product block of the template. */
    block: z.string().min(1).max(200),
    /** SKU of the block fixed at the visit start, in display order; none — `[]`. */
    products: z.array(VisitSnapshotProduct).max(5000),
  })
  .meta({ id: "VisitSnapshot" });

/**
 * ADR-0027: what the device evaluated conditions by. The server checks the answers by it, not by
 * the current catalog, and stores it with the visit.
 */
const VisitContext = z
  .object({
    /** Attributes of the outlet (standard fields and imported attributes). */
    outlet: ContextAttributes.nullish(),
    /** A snapshot for every per_product block of the template, hidden ones too. */
    snapshots: z.array(VisitSnapshot).max(200).nullish(),
  })
  .meta({ id: "VisitContext" });

/** RFC-2 key of a cancellation reason of the project (ADR-0036 п. 5). */
const ReasonKey = z
  .string()
  .regex(/^[a-z][a-z0-9_]*$/)
  .max(200);

const VisitUpload = z
  .object({
    outlet_id: z.uuid(),
    config_version: z.number().int().min(1),
    /** Template of `config_version` the visit was filled by (ADR-0017). */
    template_key: z.string().min(1).max(200),
    /** Starts at 1 and grows with every correction on the device (ADR-0040 п. 3). */
    revision: z.number().int().min(1),
    /**
     * ADR-0040 п. 1: absent or null — completed. A cancelled visit carries the header only: no
     * answers, photos, context, finish or corrected_at, revision 1 (otherwise 422
     * `invalid_cancellation`), with `cancel_reason` and `cancelled_at`.
     */
    status: z.enum(["completed", "cancelled"]).nullish(),
    started_at: z.iso.datetime({ offset: true }),
    /** Required for a completed visit; absent for a cancelled one. */
    finished_at: z.iso.datetime({ offset: true }).nullish(),
    /** Location at the start; missing or null — the visit started without coordinates. */
    start: Location.nullish(),
    finish: Location.nullish(),
    answers: z.array(Answer).max(5000),
    photos: z.array(PhotoMetadata).max(500),
    /**
     * ADR-0027: required when the template has per_product blocks; absent — a visit of a build
     * before slice 2.
     */
    context: VisitContext.nullish(),
    /** Key of a cancellation reason of the project (`settings` of the pull); cancelled only. */
    cancel_reason: ReasonKey.nullish(),
    /** Free text of the worker; cancelled only. */
    cancel_comment: z.string().max(1000).nullish(),
    /** Device time of the cancellation; required for a cancelled visit. */
    cancelled_at: z.iso.datetime({ offset: true }).nullish(),
    /**
     * Device time of finishing the correction; required with revision above 1. Judged against the
     * edit window after moving it by the device clock skew of this request (ADR-0040 п. 3).
     */
    corrected_at: z.iso.datetime({ offset: true }).nullish(),
    /** Visit duration by the device's monotonic clock, seconds (until the cancellation if cancelled). */
    duration_seconds: z.number().int().min(0).max(604_800).nullish(),
  })
  .superRefine((v, ctx) => {
    // ADR-0040 п. 1: which fields a status requires; more of the shape — 422 in the handler.
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (v.status === "cancelled") {
      if (v.cancel_reason == null) issue("cancel_reason", "required for a cancelled visit");
      if (v.cancelled_at == null) issue("cancelled_at", "required for a cancelled visit");
    } else {
      if (v.finished_at == null) issue("finished_at", "required for a completed visit");
      for (const field of ["cancel_reason", "cancel_comment", "cancelled_at"] as const) {
        if (v[field] != null) issue(field, "allowed for a cancelled visit only");
      }
    }
    if (v.revision > 1 && v.corrected_at == null) {
      issue("corrected_at", "required with revision above 1");
    }
  })
  .meta({ id: "VisitUpload" });

const VisitAccepted = z
  .object({
    /** Photos of the visit whose files the server has not received yet: upload them next. */
    missing_photo_ids: z.array(z.uuid()),
  })
  .meta({ id: "VisitAccepted" });

const REJECTION_CODES = [
  "conflict",
  "invalid_answers",
  "unknown_outlet",
  "unknown_config_version",
  "unknown_template",
  "outlet_not_assigned",
  "correction_not_supported",
  "invalid_photos",
  "edit_window_closed",
  "invalid_cancellation",
  "unknown_cancel_reason",
] as const satisfies readonly RejectionCode[];

/** 409 and 422 of a visit: rejected for good, the device does not resend it (RFC-1). */
const VisitRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(REJECTION_CODES),
    /** Violations of the answer validator (ADR-0016), with `invalid_answers` only. */
    errors: z.array(AnswerError).optional(),
  })
  .meta({ id: "VisitRejected" });

const REJECTION_MESSAGES: Record<RejectionCode, string> = {
  conflict: "Another visit or photo already has this id",
  invalid_answers: "The answers do not pass the checks of the visit template",
  unknown_outlet: "No such outlet in the project",
  unknown_config_version: "No such published config version in the project",
  unknown_template: "No such template in the config version",
  outlet_not_assigned:
    "The outlet is not assigned to you and the template allows no unplanned visits",
  // No longer given (ADR-0040 п. 8): kept for the contract.
  correction_not_supported: "Correcting a visit is not supported yet",
  invalid_photos: "The photo metadata do not match the photo answers",
  edit_window_closed: "The visit can no longer be corrected: its edit window has closed",
  invalid_cancellation:
    "A cancelled visit carries no answers, photos, context or finish and is never corrected",
  unknown_cancel_reason: "No such cancellation reason in the project",
};

const PhotoUploadUrl = z
  .object({
    /**
     * true — the photo is already uploaded (the answer of `complete` was lost): nothing to upload,
     * do not send `complete`; `url`, `headers` and `expires_at` are absent. false — they are present.
     */
    uploaded: z.boolean(),
    /** Presigned PUT of the file (S3-compatible), valid until `expires_at`; with `uploaded: false`. */
    url: z.url().optional(),
    /** Headers the PUT must carry exactly: they are signed; with `uploaded: false`. */
    headers: z.record(z.string(), z.string()).optional(),
    /** Expiry of the link; with `uploaded: false`. */
    expires_at: z.iso.datetime().optional(),
  })
  .meta({
    id: "PhotoUploadUrl",
    description:
      "uploaded: false — url, headers and expires_at are present; uploaded: true — the photo is already uploaded, they are absent (ADR-0018)",
  });

const PhotoUploadComplete = z
  .object({
    size_bytes: z.number().int().min(1),
    /** SHA-256 of the file, hex. */
    sha256: z
      .string()
      .regex(/^[0-9a-fA-F]{64}$/)
      .transform((s) => s.toLowerCase()),
  })
  .meta({ id: "PhotoUploadComplete" });

const PhotoUploaded = z
  .object({
    photo_id: z.uuid(),
    uploaded_at: z.iso.datetime(),
    /** Upload time + photo retention of the project. */
    expires_at: z.iso.datetime(),
  })
  .meta({ id: "PhotoUploaded" });

const ProjectParams = z.object({ projectId: z.uuid() });
const SyncStatusHeaders = z.object({ [DEVICE_TIME_HEADER]: optionalDeviceTime() });

/** A refused upload of the journal (ADR-0040 п. 9), without its details and outlet. */
const SyncStatusRejection = z
  .object({
    visit_id: z.uuid(),
    /** As sent; null — the body was not by the schema (400). */
    revision: z.number().int().nullable(),
    /** 400, 409 or 422. */
    http_status: z.number().int(),
    /** `code` of `VisitRejected`, or `bad_request` for a body not by the schema. */
    code: z.string(),
    received_at: z.iso.datetime(),
  })
  .meta({ id: "SyncStatusRejection" });

const SyncStatusVisits = z
  .object({
    /** Visits received in the window; a correction does not count again. */
    received: z.number().int(),
    last_received_at: z.iso.datetime().nullable(),
    /** Of them cancelled. */
    cancelled: z.number().int(),
    /** Of them corrected at least once. */
    corrected: z.number().int(),
  })
  .meta({ id: "SyncStatusVisits" });

const SyncStatusPhotos = z
  .object({
    /** The file is uploaded and confirmed by `complete`. */
    uploaded: z.number().int(),
    /** The file is not uploaded yet. */
    missing: z.number().int(),
  })
  .meta({ id: "SyncStatusPhotos" });

/**
 * RFC-1 `GET /me/sync-status` (task 3.13): what the server received from the user in the project
 * within the last `window_days` days by `received_at`, for debugging and support.
 */
const SyncStatusResponse = z
  .object({
    server_time: z.iso.datetime(),
    /** Length of the window, days (now 30). */
    window_days: z.number().int(),
    visits: SyncStatusVisits,
    /** Photos of those visits, without ones removed by a correction. */
    photos: SyncStatusPhotos,
    /** Refused uploads in the window, newest first, at most 100. */
    rejections: z.array(SyncStatusRejection).max(SYNC_STATUS_REJECTIONS_LIMIT),
  })
  .meta({ id: "SyncStatusResponse" });

export function mobileRoutes(
  service: VisitsService,
  uploads: VisitUploads,
  auth: Auth,
): FastifyPluginAsyncZod {
  return async (app) => {
    // Outbox routes: a deactivated user's outbox-only token is accepted here (ADR-0038).
    const signedIn = auth.guard("mobile", { outbox: true });

    app.put(
      "/projects/:projectId/visits/:visitId",
      {
        preHandler: signedIn,
        // ADR-0040 п. 9: a request not by the schema goes to the journal before its 400, once the
        // guard (it runs after validation) has found the user.
        attachValidation: true,
        schema: {
          summary:
            "Send a completed, cancelled or corrected visit; repeating it is safe. 201 — accepted, 200 — already accepted or corrected",
          params: VisitParams,
          headers: VisitHeaders,
          body: VisitUpload,
          response: {
            200: VisitAccepted,
            201: VisitAccepted,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            409: VisitRejected,
            422: VisitRejected,
          },
        },
      },
      async (request, reply) => {
        const { projectId, visitId } = request.params;
        if (request.validationError) {
          const params = request.params as { projectId?: unknown; visitId?: unknown };
          if (isUuid(params.projectId) && isUuid(params.visitId)) {
            const header = request.headers[DEVICE_TIME_HEADER];
            const deviceTime = typeof header === "string" ? new Date(header) : null;
            await uploads.refusedBody(
              currentUser(request),
              params.projectId,
              params.visitId,
              request.body,
              request.validationError.message,
              deviceTime && !Number.isNaN(deviceTime.getTime()) ? deviceTime : null,
              request.log,
            );
          }
          throw request.validationError;
        }
        const result = await uploads.accept(
          currentUser(request),
          projectId,
          visitId,
          request.body,
          new Date(request.headers[DEVICE_TIME_HEADER]),
          request.log,
        );
        if (!result.ok && result.reason === "forbidden") return sendFailure(reply, "forbidden");
        if (!result.ok) {
          const status = result.code === "conflict" ? 409 : 422;
          return reply.code(status).send({
            statusCode: status,
            error: status === 409 ? "Conflict" : "Unprocessable Entity",
            message: REJECTION_MESSAGES[result.code],
            code: result.code,
            ...(result.errors ? { errors: result.errors } : {}),
          });
        }
        return reply
          .code(result.created ? 201 : 200)
          .send({ missing_photo_ids: result.missingPhotoIds });
      },
    );

    app.get(
      "/projects/:projectId/me/sync-status",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "What the server received from you in the project over the last 30 days: visits, photos and refused uploads",
          params: ProjectParams,
          headers: SyncStatusHeaders,
          response: {
            200: SyncStatusResponse,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const result = await service.syncStatus(user, request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason);
        const { serverTime, visits, photos, rejections } = result.value;
        noteDeviceTime(request.log, request.headers[DEVICE_TIME_HEADER], serverTime, user.id);
        return {
          server_time: serverTime.toISOString(),
          window_days: SYNC_STATUS_WINDOW_DAYS,
          visits: {
            received: visits.received,
            last_received_at: visits.lastReceivedAt?.toISOString() ?? null,
            cancelled: visits.cancelled,
            corrected: visits.corrected,
          },
          photos,
          rejections: rejections.map((r) => ({
            visit_id: r.visitId,
            revision: r.revision,
            http_status: r.statusCode,
            code: r.code,
            received_at: r.receivedAt.toISOString(),
          })),
        };
      },
    );

    app.post(
      "/projects/:projectId/photos/:photoId/upload-url",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Presigned upload link (15 minutes) for a photo of an accepted visit; uploaded: true — already uploaded",
          params: PhotoParams,
          // ADR-0020: the file to upload; with it the link signs `content-length`. Optional for
          // compatibility only, the client of 1.8 always sends it. Nullish: Fastify validates a
          // request without a body as `null`; the document shows an optional body (app.ts).
          body: PhotoUploadComplete.nullish(),
          response: {
            200: PhotoUploadUrl,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: PhotoRejected,
            422: PhotoTooLarge,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { projectId, photoId } = request.params;
        const { body } = request;
        const result = await service.uploadUrl(
          currentUser(request),
          projectId,
          photoId,
          body ? { sizeBytes: body.size_bytes, sha256: body.sha256 } : undefined,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        if (result.value.uploaded) return { uploaded: true };
        const { url, headers, expiresAt } = result.value;
        return { uploaded: false, url, headers, expires_at: expiresAt.toISOString() };
      },
    );

    app.post(
      "/projects/:projectId/photos/:photoId/complete",
      {
        preHandler: signedIn,
        schema: {
          summary: "Confirm an uploaded photo: checks the stored object; repeating it is safe",
          params: PhotoParams,
          body: PhotoUploadComplete,
          response: {
            200: PhotoUploaded,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: PhotoRejected,
            409: PhotoRejected,
            422: PhotoTooLarge,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { projectId, photoId } = request.params;
        const result = await service.complete(
          currentUser(request),
          projectId,
          photoId,
          { sizeBytes: request.body.size_bytes, sha256: request.body.sha256 },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        const { id, uploadedAt, expiresAt } = result.value;
        return {
          photo_id: id,
          uploaded_at: uploadedAt.toISOString(),
          expires_at: expiresAt.toISOString(),
        };
      },
    );
  };
}
