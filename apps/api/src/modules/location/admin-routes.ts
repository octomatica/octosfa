// HTTP of `location` under the admin prefix: «Карта дня» — points of a staff member for a day
// (ADR-0124 п. 12) — and the settings «Журнал координат» of the project (п. 9).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { LocationLogSettings } from "../projects/index.ts";
import {
  type Failure,
  LOCATION_RETENTION_DAYS,
  type LocationService,
  MAX_DAY_POINTS,
} from "./service.ts";

const FAILURES = (
  m: Messages,
): Record<Failure, [status: number, error: string, message: string]> => ({
  not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.common.notForRole],
  location_log_disabled: [403, "Forbidden", m.location.disabled],
});

function sendFailure(reply: FastifyReply, reason: Failure, settings = false) {
  const [status, error, standard] = FAILURES(messages())[reason];
  const message =
    settings && reason === "forbidden" ? messages().location.settingsForbidden : standard;
  return reply.code(status).send({
    statusCode: status,
    error,
    message,
    ...(reason === "location_log_disabled" ? { code: reason } : {}),
  });
}

const ProjectParams = z.object({ projectId: z.uuid() });

/** 403 of «Карта дня»: `location_log_disabled` — the switch is off (В6); no `code` — the role. */
const LocationForbidden = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["location_log_disabled"]).optional(),
  })
  .meta({ id: "LocationForbidden" });

const LocationPoint = z
  .object({
    id: z.uuid(),
    /** `visit_start`, `visit_finish`, `photo`, `task_photo` or `day_map` (ADR-0124 п. 2). */
    source: z.string(),
    lat: z.number(),
    lon: z.number(),
    /** Metres, as the device reported it. */
    accuracy_m: z.number(),
    /** Time of the measurement, corrected by the skew of the device clock (ADR-0124 п. 7). */
    measured_at: z.iso.datetime(),
    /** The visit of a start, finish or photo point; it may be missing on the server. */
    visit_id: z.uuid().nullable(),
  })
  .meta({ id: "LocationPoint" });

const LocationDay = z
  .object({
    user_id: z.uuid(),
    /** The day of the project's time zone. */
    date: z.iso.date(),
    timezone: z.string(),
    /** By time of measurement. */
    points: z.array(LocationPoint),
    /** More than the points shown were measured that day. */
    truncated: z.boolean(),
  })
  .meta({ id: "LocationDay" });

const retentionDays = z
  .number()
  .int()
  .min(LOCATION_RETENTION_DAYS.min)
  .max(LOCATION_RETENTION_DAYS.max)
  .meta({ description: "Days a point is kept after its measurement" });

const LocationSettingsBody = z
  .object({
    /** Phones keep the locations they measure anyway and the API stores them (ADR-0124 п. 2). */
    enabled: z.boolean(),
    retention_days: z
      .number()
      .int()
      .meta({ description: "Days a point is kept after its measurement" }),
  })
  .meta({ id: "LocationSettings" });

const UpdateLocationSettingsRequest = z
  .strictObject({ enabled: z.boolean().optional(), retention_days: retentionDays.optional() })
  .meta({ id: "UpdateLocationSettingsRequest" });

const settingsBody = (s: LocationLogSettings) => ({
  enabled: s.enabled,
  retention_days: s.retentionDays,
});

export function adminRoutes(service: LocationService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const refusals = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/location-points",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "«Day map»: points of the location log of a staff member on a day of the project (Project admin, supervisor — their subtree)",
          description: `No lines between them: a point is where the app measured anyway, not a track. Up to ${MAX_DAY_POINTS} points. The log off — 403 \`location_log_disabled\`; the observer and Platform admin — 403 (В3); a person out of the subtree or not a member — 404.`,
          params: ProjectParams,
          querystring: z.object({ user_id: z.uuid(), date: z.iso.date() }),
          response: {
            200: LocationDay,
            400: ErrorResponse,
            401: ErrorResponse,
            403: LocationForbidden,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { user_id: userId, date } = request.query;
        const result = await service.day(
          currentUser(request),
          request.params.projectId,
          userId,
          date,
        );
        if (!result.ok) return sendFailure(reply, result.reason);
        const { timezone, points, truncated } = result.value;
        return {
          user_id: userId,
          date,
          timezone,
          points: points.map((p) => ({
            id: p.id,
            source: p.source,
            lat: p.lat,
            lon: p.lon,
            accuracy_m: p.accuracyM,
            measured_at: p.measuredAt.toISOString(),
            visit_id: p.visitId,
          })),
          truncated,
        };
      },
    );

    app.get(
      "/projects/:projectId/location-settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "The switch and the term of the location log (Platform admin, Project admin)",
          params: ProjectParams,
          response: { 200: LocationSettingsBody, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.settings(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason, true);
        return settingsBody(result.value);
      },
    );

    app.patch(
      "/projects/:projectId/location-settings",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change the switch or the term of the location log; a field left out keeps its value (Platform admin, Project admin)",
          description:
            "Phones learn the switch from their next pull. Turned off, the server stores no more points, those stored stay until their term and «Day map» is hidden (В6). A shorter term deletes at the next run of the retention job; a longer one brings nothing back.",
          params: ProjectParams,
          body: UpdateLocationSettingsRequest,
          response: { 200: LocationSettingsBody, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.settings(currentUser(request), request.params.projectId, {
          enabled: request.body.enabled,
          retentionDays: request.body.retention_days,
        });
        if (!result.ok) return sendFailure(reply, result.reason, true);
        return settingsBody(result.value);
      },
    );
  };
}
