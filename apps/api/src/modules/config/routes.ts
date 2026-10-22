// HTTP of `config` under the admin prefix (`/api/admin/v1`): visit-config versions of a project
// (task 1.4) and the draft they are published from (task 2.8, ADR-0028).
import { PUBLISH_ISSUE_CODES } from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { ConfigService, DraftView, Result, VersionRow } from "./service.ts";

const ConfigVersion = z
  .object({
    version: z.number().int(),
    published_at: z.iso.datetime(),
    published_by: z.uuid(),
  })
  .meta({ id: "ConfigVersion" });

const ConfigVersionList = z
  .object({
    /** The version the app gets; `null` until the first publication. */
    current_version: z.number().int().nullable(),
    /** Newest first. */
    versions: z.array(ConfigVersion),
  })
  .meta({ id: "ConfigVersionList" });

const VisitConfigDocument = z
  .record(z.string(), z.unknown())
  .meta({ description: "Visit config document (contracts/visit-config.schema.json, RFC-2)" });

const ConfigVersionDocument = ConfigVersion.extend({ document: VisitConfigDocument }).meta({
  id: "ConfigVersionDocument",
});

const ConfigDraft = z
  .object({
    document: VisitConfigDocument.nullable().meta({
      description:
        "Not checked against the schema until publication. Nobody saved the draft yet — the current version; nothing published either — `null`.",
    }),
    revision: z.number().int().nonnegative().meta({
      description: "Sent back with the next save, revert or publication; 0 — nobody saved it yet.",
    }),
    saved_at: z.iso.datetime().nullable(),
    saved_by: z.uuid().nullable(),
  })
  .meta({ id: "ConfigDraft" });

const Revision = z.number().int().nonnegative().max(2_147_483_647);

const SaveConfigDraftRequest = z
  .object({ revision: Revision, document: VisitConfigDocument })
  .meta({ id: "SaveConfigDraftRequest" });

const ConfigDraftRevision = z.object({ revision: Revision }).meta({ id: "ConfigDraftRevision" });

const ConfigDraftConflict = ErrorResponse.extend({
  /**
   * `draft_conflict` — the draft was saved by someone else since the request's revision;
   * `nothing_published` — revert with no published version.
   */
  code: z.enum(["draft_conflict", "nothing_published"]),
  draft: ConfigDraft,
}).meta({ id: "ConfigDraftConflict" });

const ConfigChange = z
  .object({
    kind: z.enum(["template", "block", "question"]),
    action: z.enum(["added", "removed", "changed"]),
    template: z.string(),
    key: z.string(),
    title: z.string(),
    fields: z.array(z.string()).optional(),
    conditions: z.array(z.string()).optional(),
  })
  .meta({ id: "ConfigChange" });

const PublishedConfigDraft = ConfigVersion.extend({
  previous_version: z.number().int().nullable(),
  /** `null` — the first version, nothing to compare with. */
  changes: z.array(ConfigChange).nullable(),
  /** The draft after publication: the published document. */
  draft_revision: z.number().int(),
  /**
   * Templates that active plan rules name but this version does not have, with the number of such
   * rules: their planned visits have no visit form until a rule or the template changes (ADR-0039).
   */
  plan_rules_without_template: z.array(
    z.object({ template_key: z.string(), rules: z.number().int() }),
  ),
  /**
   * Devices in use in the project (field workers and supervisors signed in) whose app does not
   * understand the `schema_version` of this version: they keep visiting on the last version they
   * understand until the app is updated (RFC-2, ADR-0044). A warning, the publication is done.
   */
  outdated_devices: z
    .array(
      z.object({
        device_id: z.uuid(),
        user_id: z.uuid(),
        user_name: z.string(),
        model: z.string(),
        app_version: z.string(),
        /** `null` — the app has not reported it (builds before task 3.8): it understands 1. */
        max_schema_version: z.number().int().nullable(),
      }),
    )
    .nullable()
    .describe(
      "Devices in use whose app does not understand the schema_version of this version (ADR-0044 п. 6); null — the list could not be read, the version is published all the same.",
    ),
}).meta({ id: "PublishedConfigDraft" });

const PublishIssue = z
  .object({
    /** Where in the document, e.g. `templates.0.blocks.1.questions.0.type`; `` — the document. */
    path: z.string(),
    code: z.enum(PUBLISH_ISSUE_CODES),
    message: z.string(),
  })
  .meta({ id: "PublishIssue" });

const PublishRejected = ErrorResponse.extend({ issues: z.array(PublishIssue) }).meta({
  id: "PublishRejected",
});

const ProjectParams = z.object({ projectId: z.uuid() });
const VersionParams = ProjectParams.extend({
  // Postgres `integer`: a larger number would fail in the query instead of a 400.
  version: z.coerce.number().int().positive().max(2_147_483_647),
});

const STATUS = {
  not_found: [404, "Not Found", "Not found"],
  forbidden: [403, "Forbidden", "Only Platform admin and Project admin edit and publish"],
} as const;

const CONFLICT_MESSAGE = {
  draft_conflict: "The draft was saved by someone else: load the current draft",
  nothing_published: "Nothing is published yet: there is no version to revert to",
} as const;

function sendFailure(reply: FastifyReply, result: Exclude<Result<unknown>, { ok: true }>) {
  if (result.reason === "rejected") {
    return reply.code(422).send({
      statusCode: 422,
      error: "Unprocessable Entity",
      message: "The document cannot be published",
      issues: result.issues,
    });
  }
  if (result.reason === "conflict") {
    return reply.code(409).send({
      statusCode: 409,
      error: "Conflict",
      message: CONFLICT_MESSAGE[result.code],
      code: result.code,
      draft: draftBody(result.draft),
    });
  }
  const [status, error, message] = STATUS[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const versionBody = (v: VersionRow) => ({
  version: v.version,
  published_at: v.publishedAt.toISOString(),
  published_by: v.publishedBy,
});

const draftBody = (d: DraftView) => ({
  document: d.document,
  revision: d.revision,
  saved_at: d.savedAt?.toISOString() ?? null,
  saved_by: d.savedBy,
});

const draftResponses = {
  200: ConfigDraft,
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
  409: ConfigDraftConflict,
};

export function adminRoutes(service: ConfigService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/projects/:projectId/config-versions",
      {
        preHandler: signedIn,
        schema: {
          summary: "Published visit-config versions of a project and the current one",
          description: "The client observer — 403 (ADR-0074).",
          params: ProjectParams,
          response: {
            200: ConfigVersionList,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.listVersions(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return {
          current_version: result.value.current,
          versions: result.value.versions.map(versionBody),
        };
      },
    );

    app.get(
      "/projects/:projectId/config-versions/:version",
      {
        preHandler: signedIn,
        schema: {
          summary: "A published version with its document (export)",
          description: "The client observer — 403 (ADR-0074).",
          params: VersionParams,
          response: {
            200: ConfigVersionDocument,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const { projectId, version } = request.params;
        const result = await service.getVersion(currentUser(request), projectId, version);
        if (!result.ok) return sendFailure(reply, result);
        return {
          ...versionBody(result.value),
          document: result.value.document as Record<string, unknown>,
        };
      },
    );

    app.get(
      "/projects/:projectId/config-draft",
      {
        preHandler: signedIn,
        schema: {
          summary: "The visit-config draft of a project (Platform admin, Project admin)",
          description:
            "Also the export of the draft. Nobody saved it yet — the current version with revision 0 (ADR-0028).",
          params: ProjectParams,
          response: {
            200: ConfigDraft,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.getDraft(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return draftBody(result.value);
      },
    );

    app.put(
      "/projects/:projectId/config-draft",
      {
        preHandler: signedIn,
        schema: {
          summary: "Save the draft (Platform admin, Project admin)",
          description:
            "Any JSON object is saved: the checks of RFC-2 run at publication. `revision` is the one the draft was read with; the draft was saved by someone else since — 409 `draft_conflict` with the draft as it is, nothing changed (ADR-0028).",
          params: ProjectParams,
          body: SaveConfigDraftRequest,
          response: draftResponses,
        },
      },
      async (request, reply) => {
        const { revision, document } = request.body;
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.saveDraft(user, projectId, revision, document);
        if (!result.ok) return sendFailure(reply, result);
        return draftBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/config-draft/revert",
      {
        preHandler: signedIn,
        schema: {
          summary: "Revert the draft to the current version (Platform admin, Project admin)",
          description:
            "Nothing published — 409 `nothing_published`; another revision — 409 `draft_conflict` (ADR-0028).",
          params: ProjectParams,
          body: ConfigDraftRevision,
          response: draftResponses,
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.revertDraft(user, projectId, request.body.revision);
        if (!result.ok) return sendFailure(reply, result);
        return draftBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/config-draft/publish",
      {
        preHandler: signedIn,
        schema: {
          summary: "Publish the draft as the next version (Platform admin, Project admin)",
          description:
            "Publishes the saved draft at `revision` with the checks of RFC-2 and the project catalog. The server sets `config_version` and `published_at`; on failure — 422 with the issues, nothing changes. On success the draft becomes the published document; `changes` — against the previous version (ADR-0028).",
          params: ProjectParams,
          body: ConfigDraftRevision,
          response: {
            201: PublishedConfigDraft,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            409: ConfigDraftConflict,
            422: PublishRejected,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.publishDraft(user, projectId, request.body.revision);
        if (!result.ok) return sendFailure(reply, result);
        const {
          version,
          previousVersion,
          changes,
          draft,
          planRulesWithoutTemplate,
          outdatedDevices,
          outdatedDevicesError,
        } = result.value;
        if (outdatedDevices === null) {
          request.log.error(
            {
              event: "config.outdated_devices_failed",
              project_id: projectId,
              err: outdatedDevicesError,
            },
            "outdated devices of a publication could not be read",
          );
        }
        request.log.info(
          {
            event: "config.published",
            project_id: projectId,
            version: version.version,
            user_id: user.id,
          },
          "visit config published",
        );
        return reply.code(201).send({
          ...versionBody(version),
          previous_version: previousVersion,
          changes,
          draft_revision: draft.revision,
          plan_rules_without_template: planRulesWithoutTemplate.map((w) => ({
            template_key: w.templateKey,
            rules: w.rules,
          })),
          outdated_devices:
            outdatedDevices?.map((d) => ({
              device_id: d.id,
              user_id: d.userId,
              user_name: d.userName,
              model: d.model,
              app_version: d.appVersion,
              max_schema_version: d.maxSchemaVersion,
            })) ?? null,
        });
      },
    );
  };
}
