// HTTP of `location` under the mobile prefix (`/api/mobile/v1`): the batch of points of the location
// log (RFC-1 §API, ADR-0124 п. 6).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { DEVICE_TIME_HEADER, isDeviceTime, requiredDeviceTime } from "../sync/index.ts";
import { type LocationService, MAX_BATCH } from "./service.ts";

const ProjectParams = z.object({ projectId: z.uuid() });

const Headers = z.object({ [DEVICE_TIME_HEADER]: requiredDeviceTime() });

const LocationPointUpload = z
  .object({
    /** Generated on the device; a repeat of the same UUID is a duplicate, never a second point. */
    id: z.uuid(),
    /**
     * Where the app measured it: `visit_start`, `visit_finish`, `photo`, `task_photo`, `day_map`
     * (ADR-0124 п. 2). A string, not an enum: a value the server does not know yet is skipped alone.
     */
    source: z.string().max(50),
    /** Degrees; out of −90…90 — the point is skipped. */
    lat: z.number(),
    /** Degrees; out of −180…180 — the point is skipped. */
    lon: z.number(),
    /** Metres, as the device reports it; negative — the point is skipped. */
    accuracy_m: z.number(),
    /**
     * Device clock when the fresh fix arrived, RFC 3339 with an offset (ADR-0124 п. 7). The server
     * corrects it by the skew of `X-Device-Time`; later than that header by more than 10 minutes,
     * or older than the term of the project, — skipped.
     */
    measured_at: z
      .string()
      .refine(isDeviceTime)
      .meta({ description: "RFC 3339 with an offset, e.g. 2026-10-17T10:31:00+02:00" }),
    /** The visit the point belongs to (start, finish, photo); it may not be on the server yet. */
    visit_id: z.uuid().nullish(),
  })
  .meta({ id: "LocationPointUpload" });

const LocationPointsUpload = z
  .object({ points: z.array(LocationPointUpload).max(MAX_BATCH) })
  .meta({ id: "LocationPointsUpload" });

const LocationPointsAccepted = z
  .object({
    /** Stored now. */
    accepted: z.number().int(),
    /** Stored before (a repeat) or twice in the batch: nothing changed. */
    duplicates: z.number().int(),
    /** Impossible values, or the log of the project is off: not stored, never will be. */
    skipped: z.number().int(),
  })
  .meta({ id: "LocationPointsAccepted" });

export function mobileRoutes(service: LocationService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    // Points measured before a deactivation go up in its upload window, as visits (ADR-0038).
    const signedIn = auth.guard("mobile", { outbox: true });

    app.post(
      "/projects/:projectId/location-points",
      {
        preHandler: signedIn,
        schema: {
          summary: `Points of the location log of the signed-in staff member, up to ${MAX_BATCH} (ADR-0124 п. 6); repeating a batch is safe`,
          description:
            "200 — the phone deletes the whole batch: each point is accepted, a duplicate or skipped. The log turned off in the project — 200 with every point skipped. A body not in the schema — 400, repeating it does not help.",
          params: ProjectParams,
          headers: Headers,
          body: LocationPointsUpload,
          response: {
            200: LocationPointsAccepted,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.upload(
          currentUser(request),
          request.params.projectId,
          request.body.points.map((p) => ({
            id: p.id,
            source: p.source,
            lat: p.lat,
            lon: p.lon,
            accuracyM: p.accuracy_m,
            measuredAt: new Date(p.measured_at),
            visitId: p.visit_id ?? null,
          })),
          new Date(request.headers[DEVICE_TIME_HEADER]),
          request.log,
        );
        if (!result.ok) {
          return reply
            .code(403)
            .send({ statusCode: 403, error: "Forbidden", message: "No access to this project" });
        }
        return result.value;
      },
    );
  };
}
