// HTTP of `tasks` under the mobile prefix (`/api/mobile/v1`): setting, changing and cancelling a
// task (RFC-1 §API, ADR-0054 п. 2, 3), its example photo (п. 5).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { SyncTask, syncTaskRecord } from "../sync/index.ts";
import {
  PHOTO_MAX_BYTES,
  PhotoRejected,
  PhotoTooLarge,
  PhotoUploadComplete,
  PhotoUploaded,
  PhotoUploadUrl,
} from "../visits/index.ts";
import {
  type Failure,
  TASK_REJECTION_CODES,
  type TaskRejectionCode,
  type TasksService,
} from "./service.ts";

/** `YYYY-MM-DD` that is a real calendar date. */
export const CalendarDate = z.iso.date();

/** Text of a task: what to do, 1–2000 characters, not blank. */
export const TaskDescription = z
  .string()
  .max(2000)
  .refine((s) => s.trim().length > 0, { message: "must not be blank" });

const TaskParams = z.object({ projectId: z.uuid(), taskId: z.uuid() });

const TaskUpload = z
  .object({
    /** Field worker or supervisor of the sender's subtree (the sender too). */
    assignee_id: z.uuid(),
    /** Active outlet of the project. */
    outlet_id: z.uuid(),
    /** Last day of the task in the project's time zone; a day in the past is accepted (offline). */
    due_date: CalendarDate,
    description: TaskDescription,
    /** At least one photo in the result. */
    photo_required: z.boolean(),
    /**
     * Generated on the device for an example photo; the file is uploaded after the task is accepted
     * by `example-photo/upload-url` and `complete`. Missing or null — no example photo.
     */
    example_photo_id: z.uuid().nullish(),
  })
  .meta({ id: "TaskUpload" });

const TaskEdit = z
  .strictObject({
    description: TaskDescription.optional(),
    due_date: CalendarDate.optional(),
    /** `cancelled` — cancel the task; there is no other value. */
    status: z.enum(["cancelled"]).optional(),
  })
  .refine(
    (b) => b.description !== undefined || b.due_date !== undefined || b.status !== undefined,
    {
      message: "at least one of description, due_date, status",
    },
  )
  .meta({ id: "TaskEdit" });

/**
 * 409 and 422 of `PUT`/`PATCH` (ADR-0054 п. 7): `conflict` — the UUID is taken by another task
 * (another body or author); `task_closed` — the task is done or cancelled; `invalid_assignee`,
 * `invalid_outlet` — not an active field worker or supervisor, not an active outlet of the
 * project. Rejected for good: sending it again does not help.
 */
const TaskRejected = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(TASK_REJECTION_CODES),
  })
  .meta({ id: "TaskRejected" });

const ExamplePhotoLink = z
  .object({
    /** Presigned GET of the file, valid until `expires_at`. */
    url: z.url(),
    expires_at: z.iso.datetime(),
  })
  .meta({ id: "TaskExamplePhotoLink" });

const MESSAGES: Record<Failure, [status: number, error: string, message: string]> = {
  forbidden: [403, "Forbidden", "No access to this project or task"],
  not_found: [404, "Not Found", "No such task"],
  conflict: [409, "Conflict", "The task id is taken by another task"],
  task_closed: [409, "Conflict", "The task is done or cancelled"],
  invalid_assignee: [
    422,
    "Unprocessable Entity",
    "The assignee is not an active field worker or supervisor of the project",
  ],
  invalid_outlet: [
    422,
    "Unprocessable Entity",
    "The outlet is not an active outlet of the project",
  ],
  invalid: [400, "Bad Request", "Invalid request"],
  invalid_cursor: [400, "Bad Request", "querystring/cursor is not a cursor of this list"],
  photo_not_found: [404, "Not Found", "No such example photo of your task"],
  not_uploaded: [409, "Conflict", "The file is not in storage: upload it again"],
  size_mismatch: [409, "Conflict", "The stored file has another size: upload it again"],
  photo_conflict: [409, "Conflict", "The photo is already uploaded with another size or SHA-256"],
  too_large: [
    422,
    "Unprocessable Entity",
    `The photo file is larger than ${PHOTO_MAX_BYTES / (1024 * 1024)} MB`,
  ],
  storage_unavailable: [503, "Service Unavailable", "Photo storage is not configured"],
};

const TASK_CODES: readonly string[] = TASK_REJECTION_CODES;

/** Machine `code` of a failure in its response schema, if it has one. */
function codeOf(reason: Failure): string | undefined {
  if (TASK_CODES.includes(reason)) return reason as TaskRejectionCode;
  if (reason === "photo_conflict") return "conflict";
  if (["photo_not_found", "not_uploaded", "size_mismatch", "too_large"].includes(reason)) {
    return reason;
  }
  return undefined;
}

/** Sends a failure; `message` (admin field refusals) replaces the standard text. */
export function sendFailure(reply: FastifyReply, reason: Failure, message?: string) {
  const [status, error, standard] = MESSAGES[reason];
  const code = codeOf(reason);
  return reply.code(status).send({
    statusCode: status,
    error,
    message: message ?? standard,
    ...(code === undefined ? {} : { code }),
  });
}

export function mobileRoutes(service: TasksService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("mobile");

    app.put(
      "/projects/:projectId/tasks/:taskId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Set a task (supervisor, RFC-1); repeating it with the same body is safe. 201 — set, 200 — already set (the task as it is now)",
          params: TaskParams,
          body: TaskUpload,
          response: {
            200: SyncTask,
            201: SyncTask,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            409: TaskRejected,
            422: TaskRejected,
          },
        },
      },
      async (request, reply) => {
        const { projectId, taskId } = request.params;
        const b = request.body;
        const result = await service.put(
          currentUser(request),
          projectId,
          taskId,
          {
            assigneeId: b.assignee_id,
            outletId: b.outlet_id,
            dueDate: b.due_date,
            description: b.description,
            photoRequired: b.photo_required,
            examplePhotoId: b.example_photo_id ?? null,
          },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return reply.code(result.value.created ? 201 : 200).send(syncTaskRecord(result.value.task));
      },
    );

    app.patch(
      "/projects/:projectId/tasks/:taskId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change the text or due date of a task, or cancel it (supervisor); the last change by server time wins",
          description:
            "A done task — 409 task_closed; a cancelled one too, except cancelling it again (200). A task of another team — 404.",
          params: TaskParams,
          body: TaskEdit,
          response: {
            200: SyncTask,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            409: TaskRejected,
          },
        },
      },
      async (request, reply) => {
        const { projectId, taskId } = request.params;
        const b = request.body;
        const result = await service.mobileChange(
          currentUser(request),
          projectId,
          taskId,
          { description: b.description, dueDate: b.due_date, cancel: b.status === "cancelled" },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return syncTaskRecord(result.value);
      },
    );

    app.post(
      "/projects/:projectId/tasks/:taskId/example-photo/upload-url",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Presigned upload link (15 minutes) for the example photo of your task; uploaded: true — already uploaded",
          params: TaskParams,
          body: PhotoUploadComplete,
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
        const { projectId, taskId } = request.params;
        const result = await service.exampleUploadUrl(currentUser(request), projectId, taskId, {
          sizeBytes: request.body.size_bytes,
          sha256: request.body.sha256,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        if (result.value.uploaded) return { uploaded: true };
        const { url, headers, expiresAt } = result.value;
        return { uploaded: false, url, headers, expires_at: expiresAt.toISOString() };
      },
    );

    app.post(
      "/projects/:projectId/tasks/:taskId/example-photo/complete",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Confirm the uploaded example photo of your task: checks the stored object; repeating it is safe",
          params: TaskParams,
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
        const { projectId, taskId } = request.params;
        const result = await service.exampleComplete(
          currentUser(request),
          projectId,
          taskId,
          { sizeBytes: request.body.size_bytes, sha256: request.body.sha256 },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        const { photoId, uploadedAt, expiresAt } = result.value;
        return {
          photo_id: photoId,
          uploaded_at: uploadedAt.toISOString(),
          expires_at: expiresAt.toISOString(),
        };
      },
    );

    app.get(
      "/projects/:projectId/tasks/:taskId/example-photo",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Download link (15 minutes) of the uploaded example photo of a task you do, set or supervise",
          params: TaskParams,
          response: {
            200: ExamplePhotoLink,
            401: ErrorResponse,
            403: ErrorResponse,
            404: PhotoRejected,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { projectId, taskId } = request.params;
        const result = await service.exampleDownload(currentUser(request), projectId, taskId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return { url: result.value.url, expires_at: result.value.expiresAt.toISOString() };
      },
    );
  };
}
