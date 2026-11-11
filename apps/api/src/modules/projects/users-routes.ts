// HTTP of the users of a project under the admin prefix (task 4.2, ADR-0051):
// `/projects/{projectId}/users…`. Platform admin and the Project admin of the project.
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import {
  type Auth,
  currentUser,
  ErrorResponse,
  UPLOAD_WINDOW_SECONDS,
  type UserDevice,
} from "../auth/index.ts";
import { USER_COLUMNS, USER_ROW_ERROR_CODES } from "./user-rows.ts";
import type { MemberRow, UserRefusal, UsersService } from "./users.ts";
import type { ImportFiles, UsersImport } from "./users-import.ts";

const REFUSALS = (
  m: Messages,
): Record<UserRefusal, readonly [400 | 403 | 404 | 409, string, string]> => ({
  not_found: [404, "Not Found", m.common.notFound],
  device_not_found: [404, "Not Found", m.common.notFound],
  forbidden: [403, "Forbidden", m.users.forbidden],
  already_member: [409, "Conflict", m.users.alreadyMember],
  other_client: [409, "Conflict", m.users.otherClient],
  other_project: [409, "Conflict", m.users.otherProject],
  supervisor_unknown: [400, "Bad Request", `body/supervisor_id ${m.users.supervisorUnknown}`],
  supervisor_not_allowed: [
    400,
    "Bad Request",
    `body/supervisor_id ${m.users.supervisorNotAllowed}`,
  ],
  can_order_not_allowed: [400, "Bad Request", `body/can_order ${m.users.canOrderNotAllowed}`],
  cycle: [409, "Conflict", `body/supervisor_id ${m.users.cycle}`],
  shared_account: [409, "Conflict", m.users.sharedAccount],
  self: [409, "Conflict", m.users.self],
  mobile_member: [409, "Conflict", m.users.mobileMember],
});

function sendRefusal(reply: FastifyReply, reason: UserRefusal) {
  const [status, error, message] = REFUSALS(messages())[reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const Role = z.enum(["project_admin", "observer", "supervisor", "field_worker"]);

const ProjectUser = z
  .object({
    id: z.uuid(),
    email: z.string(),
    name: z.string(),
    role: Role,
    /** The supervisor of a field worker or supervisor (RFC-0 org structure); `null` — none. */
    supervisor_id: z.uuid().nullable(),
    /**
     * «Может создавать заказы» (RFC-7, ADR-0127 п. 3): a field worker creates orders while the
     * project has them on; other roles — always `false` (ADR-0135).
     */
    can_order: z.boolean(),
    /** Set — deactivated (ADR-0038): no sign-in. */
    deactivated_at: z.iso.datetime().nullable(),
    /** A deactivated user's phone still uploads its outbox until then (7 days). */
    upload_until: z.iso.datetime().nullable(),
    /** When the user joined the project. */
    created_at: z.iso.datetime(),
  })
  .meta({ id: "ProjectUser" });

const userName = z.string().trim().min(1).max(200);

const CreateUserRequest = z
  .strictObject({
    email: z.string().trim().max(254).pipe(z.email()),
    name: userName,
    role: Role,
    supervisor_id: z.uuid().nullish(),
    /** Only a field worker; `true` for another role — 400 `body/can_order …`. Default `false`. */
    can_order: z.boolean().optional(),
  })
  .meta({ id: "CreateUserRequest" });

const CreatedUser = z
  .object({
    user: ProjectUser,
    /**
     * Generated password, shown once and never stored or sent again (ADR-0051 п. 3); `null` — the
     * account existed and keeps its password.
     */
    password: z.string().nullable(),
    /** The email belonged to an account already: only the membership was added. */
    existing: z.boolean(),
  })
  .meta({ id: "CreatedUser" });

const UpdateUserRequest = z
  .strictObject({
    name: userName.optional(),
    role: Role.optional(),
    /** Left out — kept; `null` — no supervisor. */
    supervisor_id: z.uuid().nullable().optional(),
    /**
     * Left out — kept; a role other than field worker turns it off. `true` with another role —
     * 400 `body/can_order …`.
     */
    can_order: z.boolean().optional(),
  })
  .meta({ id: "UpdateUserRequest" });

const UpdatedUser = z
  .object({
    user: ProjectUser,
    /** Direct reports moved to the supervisor's own supervisor when the role of a supervisor changed. */
    moved_reports: z.array(z.uuid()),
  })
  .meta({ id: "UpdatedUser" });

const NewPassword = z
  .object({ password: z.string().meta({ description: "Shown once (ADR-0051 п. 3)" }) })
  .meta({ id: "NewPassword" });

const ProjectUserDevice = z
  .object({
    id: z.uuid(),
    model: z.string(),
    os_version: z.string(),
    app_version: z.string(),
    last_sign_in_at: z.iso.datetime(),
    /** Set — revoked: the phone wipes its data at the next connection (ADR-0038). */
    revoked_at: z.iso.datetime().nullable(),
  })
  .meta({ id: "ProjectUserDevice" });

const UserImportRowError = z
  .object({
    /** Row of the file; the header is row 1. */
    row: z.number().int(),
    column: z.string().optional(),
    code: z.enum(USER_ROW_ERROR_CODES),
    message: z.string(),
  })
  .meta({ id: "UserImportRowError" });

const ImportedUsers = z
  .object({
    /** New accounts; each has its password in `credentials`. */
    created: z.number().int(),
    /** Accounts that existed: only the membership was added, the password stays. */
    joined: z.number().int(),
    /** Members whose name, role, supervisor or «can order» the file changed. */
    updated: z.number().int(),
    /** Members the file matches exactly: not written. */
    unchanged: z.number().int(),
    errors: z.array(UserImportRowError),
    /**
     * Passwords of the accounts this import created, by row: shown once, the server does not keep
     * them (ADR-0052). The admin app offers them as a file to download right away.
     */
    credentials: z.array(
      z.object({
        row: z.number().int(),
        email: z.string(),
        name: z.string(),
        password: z.string(),
      }),
    ),
  })
  .meta({ id: "ImportedUsers" });

const ListUsersQuery = z.strictObject({
  role: Role.optional(),
  supervisor_id: z
    .union([z.uuid(), z.literal("none")])
    .optional()
    .meta({ description: "A supervisor's id, or `none` — members without a supervisor" }),
  status: z.enum(["active", "deactivated"]).optional(),
});

const ProjectParams = z.object({ projectId: z.uuid() });
const UserParams = ProjectParams.extend({ userId: z.uuid() });

const iso = (at: Date | null) => at?.toISOString() ?? null;

const userBody = (m: MemberRow) => ({
  id: m.id,
  email: m.email,
  name: m.name,
  role: m.role,
  supervisor_id: m.supervisorId,
  can_order: m.canOrder,
  deactivated_at: iso(m.deactivatedAt),
  upload_until: m.deactivatedAt
    ? new Date(m.deactivatedAt.getTime() + UPLOAD_WINDOW_SECONDS * 1000).toISOString()
    : null,
  created_at: m.createdAt.toISOString(),
});

const deviceBody = (d: UserDevice) => ({
  id: d.id,
  model: d.model,
  os_version: d.osVersion,
  app_version: d.appVersion,
  last_sign_in_at: d.lastSignInAt.toISOString(),
  revoked_at: iso(d.revokedAt),
});

const RIGHTS =
  "Platform admin and the Project admin of the project; supervisor and observer — 403.";
const ACCOUNT_NOTE =
  "Changes the account in every project: a Project admin may do it only for an account that is in this project alone, otherwise 409 (ADR-0051 п. 8).";

export function usersRoutes(
  service: UsersService,
  importer: UsersImport,
  files: ImportFiles,
  auth: Auth,
): FastifyPluginAsyncZod {
  const ImportUsersRequest = z.object(files.request).meta({
    id: "ImportUsersRequest",
    description: `Known columns (the header row; case and spaces ignored): ${USER_COLUMNS.join(", ")}. email, name and role are required; role is project_admin, observer, supervisor or field_worker. supervisor_email names a supervisor of the project or of the same file, in any row. can_order — yes or no (true/false, 1/0, да/нет; empty — no): «can create orders», only for field_worker; without the column the flag stays. Other columns are ignored.`,
  });

  return async (app) => {
    const signedIn = auth.guard("admin");
    const refusals = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };
    const writeRefusals = { ...refusals, 400: ErrorResponse, 409: ErrorResponse };

    app.get(
      "/projects/:projectId/users",
      {
        preHandler: signedIn,
        schema: {
          summary: "Users of a project, by name",
          description: RIGHTS,
          params: ProjectParams,
          querystring: ListUsersQuery,
          response: { 200: z.array(ProjectUser), 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const { role, supervisor_id, status } = request.query;
        const result = await service.list(currentUser(request), request.params.projectId, {
          role,
          supervisorId: supervisor_id,
          status,
        });
        if (!result.ok) return sendRefusal(reply, result.reason);
        return result.value.map(userBody);
      },
    );

    app.post(
      "/projects/:projectId/users",
      {
        preHandler: signedIn,
        schema: {
          summary: "Add a user to a project; a new account gets a generated password",
          description: `${RIGHTS} An email that already has an account (case-insensitive) adds only the membership: name and password stay, \`password\` is null. A field worker or supervisor is a member of exactly one project. The response is not cached.`,
          params: ProjectParams,
          body: CreateUserRequest,
          response: { 201: CreatedUser, ...writeRefusals },
        },
      },
      async (request, reply) => {
        const body = request.body;
        const result = await service.create(
          currentUser(request),
          request.params.projectId,
          {
            email: body.email,
            name: body.name,
            role: body.role,
            supervisorId: body.supervisor_id ?? null,
            canOrder: body.can_order,
          },
          request.log,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        const { member, password, existing } = result.value;
        return reply
          .code(201)
          .header("cache-control", "no-store")
          .send({ user: userBody(member), password, existing });
      },
    );

    app.post(
      "/projects/:projectId/users/import",
      {
        preHandler: signedIn,
        bodyLimit: files.maxBase64 + 1024,
        schema: {
          summary: "Import users of a project from CSV or XLSX (ADR-0052)",
          description: `${RIGHTS} A new email creates an account with a generated password; an email of a member updates the name, role and supervisor; an email with an account elsewhere adds only the membership, as when adding one user. A row with an error is skipped, the others are imported. Importing the same file again creates nothing and changes no password. Without the supervisor_email column supervisors stay, without can_order — the flags. The response is not cached.`,
          params: ProjectParams,
          body: ImportUsersRequest,
          response: { 200: ImportedUsers, 400: ErrorResponse, ...refusals },
        },
      },
      async (request, reply) => {
        const { format, content_base64 } = request.body;
        const content = files.decode(content_base64);
        const result = content.ok
          ? await importer.import(
              currentUser(request),
              request.params.projectId,
              { format, content: content.value },
              request.log,
            )
          : ({ ok: false, reason: "invalid_file", message: content.message } as const);
        if (!result.ok) {
          if (result.reason !== "invalid_file") return sendRefusal(reply, result.reason);
          return reply
            .code(400)
            .send({ statusCode: 400, error: "Bad Request", message: result.message });
        }
        return reply.header("cache-control", "no-store").send(result.value);
      },
    );

    app.patch(
      "/projects/:projectId/users/:userId",
      {
        preHandler: signedIn,
        schema: {
          summary: "Change the name, role or supervisor of a user",
          description: `${RIGHTS} A field left out keeps its value. A new role ends the user's sessions (sign in again); a supervisor who stops being one hands the direct reports to their own supervisor. A supervisor from the user's own subtree — 409. The name: ${ACCOUNT_NOTE}`,
          params: UserParams,
          body: UpdateUserRequest,
          response: { 200: UpdatedUser, ...writeRefusals },
        },
      },
      async (request, reply) => {
        const body = request.body;
        const result = await service.update(
          currentUser(request),
          request.params.projectId,
          request.params.userId,
          {
            name: body.name,
            role: body.role,
            supervisorId: body.supervisor_id,
            canOrder: body.can_order,
          },
          request.log,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        return { user: userBody(result.value.member), moved_reports: result.value.movedReports };
      },
    );

    app.delete(
      "/projects/:projectId/users/:userId",
      {
        preHandler: signedIn,
        schema: {
          summary: "Remove a Project admin or observer from a project",
          description: `${RIGHTS} Ends the user's sessions. A field worker or supervisor is deactivated instead — 409.`,
          params: UserParams,
          response: { 204: z.null(), ...writeRefusals },
        },
      },
      async (request, reply) => {
        const result = await service.remove(
          currentUser(request),
          request.params.projectId,
          request.params.userId,
          request.log,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        return reply.code(204).send(null);
      },
    );

    app.post(
      "/projects/:projectId/users/:userId/reset-password",
      {
        preHandler: signedIn,
        schema: {
          summary: "Set a new generated password; every session of the user ends",
          description: `${RIGHTS} ${ACCOUNT_NOTE} The phone asks for a sign-in; visits not sent yet stay and go after it. The response is not cached.`,
          params: UserParams,
          response: { 200: NewPassword, ...writeRefusals },
        },
      },
      async (request, reply) => {
        const result = await service.resetPassword(
          currentUser(request),
          request.params.projectId,
          request.params.userId,
          request.log,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        return reply.header("cache-control", "no-store").send({ password: result.value });
      },
    );

    for (const [action, summary] of [
      ["deactivate", "Deactivate a user: no sign-in, the phone uploads its outbox for 7 days"],
      ["reactivate", "Reactivate a deactivated user"],
    ] as const) {
      app.post(
        `/projects/:projectId/users/:userId/${action}`,
        {
          preHandler: signedIn,
          schema: {
            summary,
            description: `${RIGHTS} ${ACCOUNT_NOTE} Idempotent (ADR-0038).${action === "deactivate" ? " Oneself — 409." : ""}`,
            params: UserParams,
            response: { 200: ProjectUser, ...writeRefusals },
          },
        },
        async (request, reply) => {
          const result = await service[action](
            currentUser(request),
            request.params.projectId,
            request.params.userId,
            request.log,
          );
          if (!result.ok) return sendRefusal(reply, result.reason);
          return userBody(result.value);
        },
      );
    }

    app.get(
      "/projects/:projectId/users/:userId/devices",
      {
        preHandler: signedIn,
        schema: {
          summary: "Devices of a user, most recent sign-in first",
          description: RIGHTS,
          params: UserParams,
          response: { 200: z.array(ProjectUserDevice), ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.devices(
          currentUser(request),
          request.params.projectId,
          request.params.userId,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        return result.value.map(deviceBody);
      },
    );

    app.post(
      "/projects/:projectId/users/:userId/devices/:deviceId/revoke",
      {
        preHandler: signedIn,
        schema: {
          summary: "Revoke one device of a user: the phone wipes its data at the next connection",
          description: `${RIGHTS} ${ACCOUNT_NOTE} Visits not sent from that phone are lost; other devices are not touched. Idempotent (ADR-0038).`,
          params: UserParams.extend({ deviceId: z.uuid() }),
          response: { 200: ProjectUserDevice, ...writeRefusals },
        },
      },
      async (request, reply) => {
        const result = await service.revokeDevice(
          currentUser(request),
          request.params.projectId,
          request.params.userId,
          request.params.deviceId.toLowerCase(),
          request.log,
        );
        if (!result.ok) return sendRefusal(reply, result.reason);
        return deviceBody(result.value);
      },
    );
  };
}
