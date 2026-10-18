// HTTP of `visits` under the mobile prefix (`/api/mobile/v1`): photo upload (RFC-1 «Фото»).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { Failure, VisitsService } from "./service.ts";

const FAILURES: Record<Failure, [status: number, error: string, message: string]> = {
  forbidden: [403, "Forbidden", "No access to this project"],
  not_found: [404, "Not Found", "No such photo of an accepted visit"],
  already_uploaded: [409, "Conflict", "The photo is already uploaded"],
  conflict: [409, "Conflict", "The photo is already uploaded with another size or SHA-256"],
  not_uploaded: [422, "Unprocessable Entity", "The file is not in storage: upload it again"],
  size_mismatch: [422, "Unprocessable Entity", "The stored file has another size: upload it again"],
  storage_unavailable: [503, "Service Unavailable", "Photo storage is not configured"],
};

/** Sends the failure of a service result; the message never carries data of the request. */
function sendFailure(reply: FastifyReply, reason: Failure) {
  const [status, error, message] = FAILURES[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const PhotoParams = z.object({ projectId: z.uuid(), photoId: z.uuid() });

const PhotoUploadUrl = z
  .object({
    /** Presigned PUT of the file (S3-compatible), valid until `expires_at`. */
    url: z.url(),
    /** Headers the PUT must carry exactly: they are signed. */
    headers: z.record(z.string(), z.string()),
    expires_at: z.iso.datetime(),
  })
  .meta({ id: "PhotoUploadUrl" });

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

export function mobileRoutes(service: VisitsService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("mobile");

    app.post(
      "/projects/:projectId/photos/:photoId/upload-url",
      {
        preHandler: signedIn,
        schema: {
          summary: "Presigned upload link (15 minutes) for a photo of an accepted visit",
          params: PhotoParams,
          response: {
            200: PhotoUploadUrl,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            409: ErrorResponse,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { projectId, photoId } = request.params;
        const result = await service.uploadUrl(currentUser(request), projectId, photoId);
        if (!result.ok) return sendFailure(reply, result.reason);
        const { url, headers, expiresAt } = result.value;
        return { url, headers, expires_at: expiresAt.toISOString() };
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
            404: ErrorResponse,
            409: ErrorResponse,
            422: ErrorResponse,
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
