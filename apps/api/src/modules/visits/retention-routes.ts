// HTTP of the photo retention of a project under the admin prefix (task 7.4, В3, ADR-0086): the term
// with the next deletion, the effect of a new term before it is saved, and the change.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { AdminFailure } from "./admin.ts";
import {
  type DeletionDay,
  type PhotoRetention,
  type PhotoRetentionService,
  RETENTION_MONTHS,
  SHORTEN_DELAY_DAYS,
} from "./retention.ts";

const FAILURES = (
  m: Messages,
): Partial<Record<AdminFailure, [status: number, error: string, message: string]>> => ({
  not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.visits.retentionForbidden],
});

function sendFailure(reply: FastifyReply, reason: AdminFailure) {
  const m = messages();
  const [status, error, message] = FAILURES(m)[reason] ?? [
    500,
    "Internal Server Error",
    m.common.internal,
  ];
  return reply.code(status).send({ statusCode: status, error, message });
}

const ProjectParams = z.object({ projectId: z.uuid() });

const months = z
  .number()
  .int()
  .min(RETENTION_MONTHS.min)
  .max(RETENTION_MONTHS.max)
  .meta({ description: "Photo retention in months from the upload of a photo" });

const DeletionDayBody = z
  .object({
    /** Day in the project's time zone. */
    date: z.iso.date(),
    count: z.number().int(),
  })
  .meta({ id: "PhotoDeletionDay" });

const PhotoRetentionBody = z
  .object({
    months: z.number().int(),
    /**
     * Some photo of the project was already deleted by retention: the reminder before the first
     * deletion (3 months, 1 month, 2 weeks) is over.
     */
    deletion_started: z.boolean(),
    /**
     * The earliest day photos not deleted yet are due (today, if already due), and how many;
     * `null` — none uploaded.
     */
    next_deletion: DeletionDayBody.nullable(),
  })
  .meta({ id: "PhotoRetention" });

const RetentionPreviewBody = z
  .object({
    months: z.number().int(),
    /** Shorter than the current term: ask to confirm. */
    shorter: z.boolean(),
    /**
     * Photos the new term makes due within 14 days, all deleted on that day; `null` — none.
     */
    soon: DeletionDayBody.nullable(),
    /** The first day of deletion under the new term, as `PhotoRetention.next_deletion`. */
    next_deletion: DeletionDayBody.nullable(),
  })
  .meta({ id: "PhotoRetentionPreview" });

const UpdatePhotoRetentionRequest = z.strictObject({ months }).meta({
  id: "UpdatePhotoRetentionRequest",
});

const dayBody = (d: DeletionDay | null) => d && { date: d.date, count: d.count };

const retentionBody = (r: PhotoRetention) => ({
  months: r.months,
  deletion_started: r.deletionStarted,
  next_deletion: dayBody(r.nextDeletion),
});

const refusals = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

export function retentionRoutes(service: PhotoRetentionService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/projects/:projectId/photo-retention",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Photo retention of a project and its next deletion (Platform admin, Project admin)",
          description:
            "The home page shows a reminder 3 months, 1 month and 2 weeks before the first deletion; the observer and supervisors get 403 (В3, ADR-0086).",
          params: ProjectParams,
          response: { 200: PhotoRetentionBody, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.get(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return retentionBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/photo-retention/preview",
      {
        preHandler: signedIn,
        schema: {
          summary: "What a new photo retention would delete, before it is saved",
          description: `Nothing is changed. A shorter term deletes nothing earlier than ${SHORTEN_DELAY_DAYS} days from now: \`soon\` counts the photos deleted then.`,
          params: ProjectParams,
          querystring: z.object({ months: z.coerce.number().pipe(months) }),
          response: { 200: RetentionPreviewBody, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.preview(
          currentUser(request),
          request.params.projectId,
          request.query.months,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        const { months, shorter, soon, nextDeletion } = result.value;
        return { months, shorter, soon: dayBody(soon), next_deletion: dayBody(nextDeletion) };
      },
    );

    app.put(
      "/projects/:projectId/photo-retention",
      {
        preHandler: signedIn,
        schema: {
          summary: "Change the photo retention of a project (Platform admin, Project admin)",
          description: `Moves the term of every photo not deleted yet to its upload time plus the new retention, example photos of tasks too; a shorter term deletes nothing earlier than ${SHORTEN_DELAY_DAYS} days from now. Deleted photos do not come back.`,
          params: ProjectParams,
          body: UpdatePhotoRetentionRequest,
          response: { 200: PhotoRetentionBody, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.set(
          currentUser(request),
          request.params.projectId,
          request.body.months,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        return retentionBody(result.value);
      },
    );
  };
}
