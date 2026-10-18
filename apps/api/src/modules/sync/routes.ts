// HTTP of `sync` under the mobile prefix (`/api/mobile/v1`): pull and config (ADR-0019).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { SyncOutletRow } from "../catalog/index.ts";
import { DEVICE_TIME_HEADER, noteDeviceTime, optionalDeviceTime } from "./device-time.ts";
import type { StreamPage, SyncService } from "./service.ts";

const ProjectParams = z.object({ projectId: z.uuid() });
const ConfigParams = z.object({
  projectId: z.uuid(),
  version: z.coerce.number().int().min(1).max(2_147_483_647),
});

const StreamCursor = z
  .object({
    /** From `next_cursor` of the previous page; `null` or missing — from the beginning. */
    cursor: z.string().nullish(),
  })
  .meta({ id: "SyncStreamCursor" });

const SyncPullRequest = z
  .object({
    /**
     * Streams to pull, each with its cursor. An unknown stream is a contract error (400); later
     * slices add streams as new optional properties (ADR-0019 п. 7).
     */
    // Nullish, not optional: the Dart generator takes an optional `$ref` for a required field.
    // `null` is the same as missing — the stream is not requested.
    streams: z.strictObject({ outlets: StreamCursor.nullish() }).meta({ id: "SyncPullStreams" }),
  })
  .meta({ id: "SyncPullRequest" });

const SyncOutlet = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    region: z.string().nullable(),
    chain: z.string().nullable(),
    channel: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    /** Empty: the radius of the visit template applies (RFC-2 `gps.radius_m`). */
    geofence_radius_m: z.number().int().nullable(),
    /** IANA time zone of the outlet (ADR-0003). */
    timezone: z.string(),
    /** Values of the extra fields by attribute key. */
    attributes: z.record(z.string(), z.string()),
    /** false — deactivated: keep it for visits already made, offer no new ones. */
    active: z.boolean(),
  })
  .meta({ id: "SyncOutlet" });

const SyncOutletsPage = z
  .object({
    records: z.array(SyncOutlet),
    /** Cursor of the next request; `null` only with `scope_changed`. */
    next_cursor: z.string().nullable(),
    /** true — request again with `next_cursor`. */
    has_more: z.boolean(),
    /**
     * true — the cursor no longer fits (assignments changed, or the stream format): `records` is
     * empty; drop the cursor, pull the stream from the beginning and, after its last page, delete
     * the local outlets that did not come (ADR-0019 п. 4).
     */
    scope_changed: z.boolean(),
  })
  .meta({ id: "SyncOutletsPage" });

const SyncPullResponse = z
  .object({
    /** Number of the current published config version; `null` — nothing is published. */
    config_version: z.number().int().nullable(),
    /** Only the requested streams. */
    // Missing — not requested (the server never sends `null`); nullable for the Dart generator.
    streams: z.object({ outlets: SyncOutletsPage.nullish() }).meta({ id: "SyncPulledStreams" }),
  })
  .meta({ id: "SyncPullResponse" });

// Any JSON in the contract: a typed map makes the Dart client call `dynamic.fromJson`.
const VisitConfigDocument = z.unknown().meta({
  type: "object",
  description:
    "The published visit config document as stored, defaults filled in: contracts/visit-config.schema.json, parsed on the device by sfa_config (ADR-0019)",
});

const PullHeaders = z.object({ [DEVICE_TIME_HEADER]: optionalDeviceTime() });
const ConfigHeaders = z.object({
  "if-none-match": z
    .string()
    .optional()
    .meta({ description: "ETag of a downloaded copy, or *: 304 if it is still this version" }),
  [DEVICE_TIME_HEADER]: optionalDeviceTime(),
});

/** A published version never changes: the client may keep it for good. */
const CACHE_CONTROL = "private, max-age=31536000, immutable";

/** Strong ETag of a version: the id of its immutable row (ADR-0019 п. 10). */
export const etagOf = (id: string) => `"${id}"`;

/** RFC 9110 If-None-Match: `*` or a list of tags, compared weakly (`W/` ignored). */
export function matchesIfNoneMatch(header: string | undefined, etag: string): boolean {
  if (header === undefined) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((tag) => tag.trim().replace(/^W\//, "") === etag);
}

function forbidden(reply: FastifyReply) {
  return reply.code(403).send({
    statusCode: 403,
    error: "Forbidden",
    message: "No access to this project",
  });
}

const outletRecord = (r: SyncOutletRow) => ({
  id: r.id,
  external_code: r.externalCode,
  name: r.name,
  address: r.address,
  city: r.city,
  region: r.region,
  chain: r.chain,
  channel: r.channel,
  latitude: r.latitude,
  longitude: r.longitude,
  geofence_radius_m: r.geofenceRadiusM,
  timezone: r.timezone,
  attributes: r.attributes,
  active: r.active,
});

const page = (p: StreamPage<SyncOutletRow>) => ({
  records: p.records.map(outletRecord),
  next_cursor: p.nextCursor,
  has_more: p.hasMore,
  scope_changed: p.scopeChanged,
});

export function mobileRoutes(
  service: SyncService,
  auth: Auth,
  now: () => Date,
): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("mobile");

    app.post(
      "/projects/:projectId/sync/pull",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Pull reference data by streams (up to 500 records per stream and page) and the current config version",
          params: ProjectParams,
          headers: PullHeaders,
          body: SyncPullRequest,
          response: {
            200: SyncPullResponse,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        noteDeviceTime(request.log, request.headers[DEVICE_TIME_HEADER], now(), user.id);
        const result = await service.pull(
          user,
          request.params.projectId,
          request.body,
          request.log,
        );
        if (!result.ok) return forbidden(reply);
        const { outlets } = result.value.streams;
        return {
          config_version: result.value.configVersion,
          streams: outlets ? { outlets: page(outlets) } : {},
        };
      },
    );

    app.get(
      "/projects/:projectId/config/:version",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "A published visit config version of the project; ETag, If-None-Match → 304 (ADR-0019)",
          description:
            "Any published version of the project, as stored. ETag — strong, stable for the version; Cache-Control: private, max-age=31536000, immutable. If-None-Match with that ETag or * → 304 without a body. No such version in the project → 404.",
          params: ConfigParams,
          headers: ConfigHeaders,
          response: {
            200: VisitConfigDocument,
            // No body: `type: "null"` makes @fastify/swagger document the response without content.
            304: z.null().meta({
              type: "null",
              description: "Not modified: the downloaded copy is this version",
            } as Record<string, unknown>),
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        noteDeviceTime(request.log, request.headers[DEVICE_TIME_HEADER], now(), user.id);
        const { projectId, version } = request.params;
        const result = await service.config(user, projectId, version);
        if (!result.ok && result.reason === "forbidden") return forbidden(reply);
        if (!result.ok) {
          return reply.code(404).send({
            statusCode: 404,
            error: "Not Found",
            message: "No such published config version in the project",
          });
        }
        const etag = etagOf(result.value.id);
        reply.header("etag", etag).header("cache-control", CACHE_CONTROL);
        if (matchesIfNoneMatch(request.headers["if-none-match"], etag)) {
          // No payload at all: `send(null)` would serialize `null` into the body.
          return reply.code(304).send(undefined as unknown as null);
        }
        return result.value.document;
      },
    );
  };
}
