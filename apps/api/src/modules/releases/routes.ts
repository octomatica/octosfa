// HTTP of `releases` under the admin prefix (`/api/admin/v1`): the section «App versions» (task 7.6,
// ADR-0069 п. 12–15).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { ReleaseFields, ReleaseRow } from "./platform/store.ts";
import type { ReleaseList, ReleaseRefusal, ReleasesService, ReleaseView } from "./service.ts";

const FAILURE: Record<ReleaseRefusal, readonly [number, string, string]> = {
  not_found: [404, "Not Found", "Not found"],
  version_taken: [409, "Conflict", "body/version A release with this version already exists"],
  build_taken: [409, "Conflict", "body/build A release with this build already exists"],
  released_at_required: [400, "Bad Request", "body/released_at Required for a released version"],
  minimum_not_released: [
    400,
    "Bad Request",
    "body/min_supported Only a released version can be the minimum supported one",
  ],
  minimum_conflict: [
    409,
    "Conflict",
    "body/min_supported Another version was marked the minimum at the same time: reload and retry",
  ],
  minimum_stays_released: [
    400,
    "Bad Request",
    "body/status The minimum supported version stays released: mark another version as the minimum first",
  ],
};

function sendFailure(reply: FastifyReply, reason: ReleaseRefusal) {
  const [status, error, message] = FAILURE[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const Platform = z.enum(["android", "ios"]);
const Status = z.enum(["testing", "released", "withdrawn"]).meta({
  description:
    "`testing` — testers only; `released` — out to users, the highest one is the latest; `withdrawn` — pulled back (ADR-0069 п. 7)",
});

const AppRelease = z
  .object({
    id: z.uuid(),
    /** `MAJOR.MINOR.PATCH`, as the tag `mobile/vX.Y.Z`. */
    version: z.string(),
    build: z.number().int(),
    platforms: z.array(Platform),
    status: Status,
    released_at: z.iso.date().nullable(),
    /** Release notes for users, Markdown, English. */
    notes: z.string(),
    min_supported: z.boolean(),
    play_store_url: z.string().nullable(),
    app_store_url: z.string().nullable(),
    created_at: z.iso.datetime(),
    updated_at: z.iso.datetime(),
  })
  .meta({ id: "AppRelease" });

const AppReleaseListItem = AppRelease.extend({
  /** Badge «Latest»: the highest released version. */
  latest: z.boolean(),
  devices_on_version: z.number().int().meta({
    description: "Devices in use with this version (any build), ADR-0069 п. 14",
  }),
  devices_below_version: z.number().int().meta({
    description:
      "Devices in use older than this version: the confirmation of a new minimum (ADR-0069 п. 15)",
  }),
}).meta({ id: "AppReleaseListItem" });

const AppReleaseList = z
  .object({
    releases: z.array(AppReleaseListItem),
    min_app_version: z.string().meta({
      description:
        "The minimum served now, as `X-Min-App-Version`: the minimum supported release or `MIN_APP_VERSION` of the environment, whichever is higher",
    }),
    latest_version: z.string().nullable(),
    devices: z
      .object({
        scope: z.enum(["all", "own"]).meta({
          description:
            "`all` — every project (Platform admin); `own` — the projects where the user is Project admin or observer",
        }),
        below_minimum: z.array(
          z.object({
            project_id: z.uuid(),
            project_name: z.string(),
            tenant_name: z.string().meta({ description: "The client of the project" }),
            devices: z.number().int(),
          }),
        ),
      })
      .meta({
        description:
          "Devices in use (mobile members, not revoked, active user, live session) older than the minimum, by project, ordered by client and project name",
      }),
  })
  .meta({ id: "AppReleaseList" });

/** SemVer without leading zeros: `01.2.0` would be another row than `1.2.0`. */
const VERSION = /^(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;

const fields = {
  version: z.string().regex(VERSION, { error: "Not a version MAJOR.MINOR.PATCH" }),
  build: z.number().int().min(1).max(2_147_483_647),
  platforms: z
    .array(Platform)
    .min(1)
    .max(2)
    .refine((p) => new Set(p).size === p.length, { error: "Platforms repeat" }),
  status: Status,
  released_at: z.iso.date().nullable(),
  notes: z.string().max(20_000),
  min_supported: z.boolean(),
  play_store_url: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable(),
  app_store_url: z
    .url({ protocol: /^https$/ })
    .max(500)
    .nullable(),
};

const CreateAppReleaseRequest = z
  .strictObject({
    ...fields,
    released_at: fields.released_at.optional(),
    notes: fields.notes.optional(),
    min_supported: fields.min_supported.optional(),
    play_store_url: fields.play_store_url.optional(),
    app_store_url: fields.app_store_url.optional(),
  })
  .meta({ id: "CreateAppReleaseRequest" });

const UpdateAppReleaseRequest = z
  .strictObject(
    Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v.optional()])) as {
      [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]>;
    },
  )
  .meta({ id: "UpdateAppReleaseRequest" });

const ReleaseParams = z.object({ releaseId: z.uuid() });

type Body = Partial<z.infer<typeof UpdateAppReleaseRequest>>;

/** The fields of a request body; a field not sent stays out. */
function changeOf(body: Body): Partial<ReleaseFields> {
  const change: Partial<ReleaseFields> = {};
  if (body.version !== undefined) change.version = body.version;
  if (body.build !== undefined) change.build = body.build;
  if (body.platforms !== undefined) change.platforms = body.platforms;
  if (body.status !== undefined) change.status = body.status;
  if (body.released_at !== undefined) change.releasedAt = body.released_at;
  if (body.notes !== undefined) change.notes = body.notes;
  if (body.min_supported !== undefined) change.minSupported = body.min_supported;
  if (body.play_store_url !== undefined) change.playStoreUrl = body.play_store_url;
  if (body.app_store_url !== undefined) change.appStoreUrl = body.app_store_url;
  return change;
}

const releaseBody = (r: ReleaseRow) => ({
  id: r.id,
  version: r.version,
  build: r.build,
  platforms: r.platforms,
  status: r.status,
  released_at: r.releasedAt,
  notes: r.notes,
  min_supported: r.minSupported,
  play_store_url: r.playStoreUrl,
  app_store_url: r.appStoreUrl,
  created_at: r.createdAt.toISOString(),
  updated_at: r.updatedAt.toISOString(),
});

const listItemBody = (r: ReleaseView) => ({
  ...releaseBody(r),
  latest: r.latest,
  devices_on_version: r.devicesOnVersion,
  devices_below_version: r.devicesBelowVersion,
});

const listBody = (l: ReleaseList) => ({
  releases: l.releases.map(listItemBody),
  min_app_version: l.minAppVersion,
  latest_version: l.latestVersion,
  devices: {
    scope: l.devices.scope,
    below_minimum: l.devices.belowMinimum.map((p) => ({
      project_id: p.projectId,
      project_name: p.projectName,
      tenant_name: p.tenantName,
      devices: p.devices,
    })),
  },
});

export function adminRoutes(service: ReleasesService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const platformAdmin = auth.guard("admin", { platformAdmin: true });

    app.get(
      "/app-releases",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Releases of the mobile app, newest first, with devices in use by version (Platform admin, Project admin, observer; ADR-0069 п. 13)",
          response: { 200: AppReleaseList, 401: ErrorResponse, 403: ErrorResponse },
        },
      },
      async (request, reply) => {
        const list = await service.list(currentUser(request));
        if (!list) {
          return reply.code(403).send({
            statusCode: 403,
            error: "Forbidden",
            message: "Platform admin, Project admin or observer only",
          });
        }
        return listBody(list);
      },
    );

    app.post(
      "/app-releases",
      {
        preHandler: platformAdmin,
        schema: {
          summary:
            "Add a release (Platform admin); `min_supported` takes the flag off the previous minimum",
          body: CreateAppReleaseRequest,
          response: {
            201: AppRelease,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            409: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const body = request.body;
        const result = await service.create({
          version: body.version,
          build: body.build,
          platforms: body.platforms,
          status: body.status,
          releasedAt: body.released_at ?? null,
          notes: body.notes ?? "",
          minSupported: body.min_supported ?? false,
          playStoreUrl: body.play_store_url ?? null,
          appStoreUrl: body.app_store_url ?? null,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        request.log.info(
          {
            event: "releases.created",
            release_id: result.value.id,
            user_id: currentUser(request).id,
          },
          "app release added",
        );
        return reply.code(201).send(releaseBody(result.value));
      },
    );

    app.patch(
      "/app-releases/:releaseId",
      {
        preHandler: platformAdmin,
        schema: {
          summary:
            "Edit a release (Platform admin): a field not sent does not change; releases are not deleted — `withdrawn`",
          params: ReleaseParams,
          body: UpdateAppReleaseRequest,
          response: {
            200: AppRelease,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            409: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.update(request.params.releaseId, changeOf(request.body));
        if (!result.ok) return sendFailure(reply, result.reason);
        request.log.info(
          {
            event: "releases.updated",
            release_id: result.value.id,
            user_id: currentUser(request).id,
          },
          "app release edited",
        );
        return releaseBody(result.value);
      },
    );
  };
}
