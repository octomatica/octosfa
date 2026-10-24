// HTTP of the settings «Messenger» of a project under the admin prefix (task M.6, ADR-0100 п. 7, 8,
// ADR-0104): the switch, both terms and the flags of team chats and «Announcements» (task M.9,
// ADR-0110), the effect of new terms before they are saved, and the change.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { MessengerSettings } from "../projects/index.ts";
import {
  CHAT_RETENTION_MONTHS,
  type DeletionDay,
  type MessengerSettingsService,
  type SettingsFailure,
  SHORTEN_DELAY_DAYS,
} from "./retention.ts";

const FAILURES = (
  m: Messages,
): Record<SettingsFailure, [status: number, error: string, message: string]> => ({
  not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.chat.settingsForbidden],
  media_longer: [400, "Bad Request", m.chat.mediaLonger],
});

function sendFailure(reply: FastifyReply, reason: SettingsFailure) {
  const [status, error, message] = FAILURES(messages())[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const ProjectParams = z.object({ projectId: z.uuid() });

const months = (description: string) =>
  z
    .number()
    .int()
    .min(CHAT_RETENTION_MONTHS.min)
    .max(CHAT_RETENTION_MONTHS.max)
    .meta({ description });

const MESSAGES_TERM = "Months a message keeps its text after it was sent";
const FILES_TERM =
  "Months a photo or file of a message is kept after its upload; not longer than the messages";

const TEAM_CHATS =
  "The team chat of every supervisor is shown (ADR-0110); off hides it from everyone and closes its routes, the messages stay until their term";
const ANNOUNCEMENTS = "«Announcements» is shown, the same way";

const MessengerSettingsBody = z
  .object({
    /** The apps show «Chats» and the routes of the messenger answer (ADR-0100 п. 8). */
    enabled: z.boolean(),
    retention_months: z.number().int().meta({ description: MESSAGES_TERM }),
    media_retention_months: z.number().int().meta({ description: FILES_TERM }),
    team_chats_enabled: z.boolean().meta({ description: TEAM_CHATS }),
    announcements_enabled: z.boolean().meta({ description: ANNOUNCEMENTS }),
  })
  .meta({ id: "MessengerSettings" });

const DeletionDayBody = z
  .object({
    /** Day in the project's time zone. */
    date: z.iso.date(),
    count: z.number().int(),
  })
  .meta({ id: "ChatDeletionDay" });

const MessengerPreviewBody = z
  .object({
    retention_months: z.number().int(),
    media_retention_months: z.number().int(),
    /** One of the terms is shorter than now: ask to confirm. */
    shorter: z.boolean(),
    /** Messages the new term makes due within 14 days, all deleted on that day; `null` — none. */
    messages: DeletionDayBody.nullable(),
    /** Photos and files the new term makes due within 14 days, the same way. */
    files: DeletionDayBody.nullable(),
  })
  .meta({ id: "MessengerSettingsPreview" });

const UpdateMessengerSettingsRequest = z
  .strictObject({
    enabled: z.boolean().optional(),
    retention_months: months(MESSAGES_TERM).optional(),
    media_retention_months: months(FILES_TERM).optional(),
    team_chats_enabled: z.boolean().meta({ description: TEAM_CHATS }).optional(),
    announcements_enabled: z.boolean().meta({ description: ANNOUNCEMENTS }).optional(),
  })
  .meta({ id: "UpdateMessengerSettingsRequest" });

const settingsBody = (s: MessengerSettings) => ({
  enabled: s.enabled,
  retention_months: s.retentionMonths,
  media_retention_months: s.mediaRetentionMonths,
  team_chats_enabled: s.teamChats,
  announcements_enabled: s.announcements,
});

const dayBody = (d: DeletionDay | null) => d && { date: d.date, count: d.count };

export function messengerSettingsRoutes(
  service: MessengerSettingsService,
  auth: Auth,
): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    // Inside: `projects` loads this module while `auth` is still loading (ErrorResponse).
    const refusals = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/messenger-settings",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "The switch, the terms and the flags of the messenger (Platform admin, Project admin)",
          description:
            "The observer and supervisors get 403; nothing of the chats themselves is shown (ADR-0100 п. 4).",
          params: ProjectParams,
          response: { 200: MessengerSettingsBody, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.get(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return settingsBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/messenger-settings/preview",
      {
        preHandler: signedIn,
        schema: {
          summary: "What new terms of the messenger would delete, before they are saved",
          description: `Nothing is changed. A shorter term deletes nothing earlier than ${SHORTEN_DELAY_DAYS} days from now: \`messages\` and \`files\` count what is deleted then. Files longer than messages — 400.`,
          params: ProjectParams,
          querystring: z.object({
            retention_months: z.coerce.number().pipe(months(MESSAGES_TERM)),
            media_retention_months: z.coerce.number().pipe(months(FILES_TERM)),
          }),
          response: { 200: MessengerPreviewBody, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.preview(currentUser(request), request.params.projectId, {
          retentionMonths: request.query.retention_months,
          mediaRetentionMonths: request.query.media_retention_months,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        const p = result.value;
        return {
          retention_months: p.retentionMonths,
          media_retention_months: p.mediaRetentionMonths,
          shorter: p.shorter,
          messages: dayBody(p.messages),
          files: dayBody(p.files),
        };
      },
    );

    app.put(
      "/projects/:projectId/messenger-settings",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change the switch, the terms or the flags of the messenger (Platform admin, Project admin)",
          description: `A field left out keeps its value. A new term moves the term of every message (from its sending) or file (from its upload) not deleted yet; a shorter one deletes nothing earlier than ${SHORTEN_DELAY_DAYS} days from now, deleted ones do not come back. Files longer than messages — 400. Turned off, the messages stay until their term.`,
          params: ProjectParams,
          body: UpdateMessengerSettingsRequest,
          response: { 200: MessengerSettingsBody, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const body = request.body;
        const result = await service.set(currentUser(request), request.params.projectId, {
          enabled: body.enabled,
          retentionMonths: body.retention_months,
          mediaRetentionMonths: body.media_retention_months,
          teamChats: body.team_chats_enabled,
          announcements: body.announcements_enabled,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return settingsBody(result.value);
      },
    );
  };
}
