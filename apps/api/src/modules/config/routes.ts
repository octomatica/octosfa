// HTTP of `config` under the admin prefix (`/api/admin/v1`): visit-config versions of a project
// (task 1.4).
import type { PublishIssueCode } from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { ConfigService, Result, VersionRow } from "./service.ts";

const ISSUE_CODES = [
  "schema",
  "schema_version",
  "duplicate_key",
  "key_type_mismatch",
  "key_type_changed",
  "unsupported",
] as const satisfies readonly PublishIssueCode[];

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

const PublishConfigRequest = z
  .object({ document: VisitConfigDocument })
  .meta({ id: "PublishConfigRequest" });

const PublishIssue = z
  .object({
    /** Where in the document, e.g. `templates.0.blocks.1.questions.0.type`; `` — the document. */
    path: z.string(),
    code: z.enum(ISSUE_CODES),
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
  forbidden: [403, "Forbidden", "Only Platform admin and Project admin publish"],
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
  const [status, error, message] = STATUS[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const versionBody = (v: VersionRow) => ({
  version: v.version,
  published_at: v.publishedAt.toISOString(),
  published_by: v.publishedBy,
});

export function adminRoutes(service: ConfigService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/projects/:projectId/config-versions",
      {
        preHandler: signedIn,
        schema: {
          summary: "Published visit-config versions of a project and the current one",
          params: ProjectParams,
          response: { 200: ConfigVersionList, 401: ErrorResponse, 404: ErrorResponse },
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
          params: VersionParams,
          response: { 200: ConfigVersionDocument, 401: ErrorResponse, 404: ErrorResponse },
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

    app.post(
      "/projects/:projectId/config-versions",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Publish a visit-config document as the next version (Platform admin, Project admin)",
          description:
            "The server sets `config_version` and `published_at`. Checks of RFC-2 in the scope of slice 1; on failure — 422 with the issues, the current version is unchanged.",
          params: ProjectParams,
          body: PublishConfigRequest,
          response: {
            201: ConfigVersion,
            400: ErrorResponse,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
            422: PublishRejected,
          },
        },
      },
      async (request, reply) => {
        const user = currentUser(request);
        const { projectId } = request.params;
        const result = await service.publish(user, projectId, request.body.document);
        if (!result.ok) return sendFailure(reply, result);
        request.log.info(
          {
            event: "config.published",
            project_id: projectId,
            version: result.value.version,
            user_id: user.id,
          },
          "visit config published",
        );
        return reply.code(201).send(versionBody(result.value));
      },
    );
  };
}
