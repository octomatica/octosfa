// HTTP of `projects` under the admin prefix (`/api/admin/v1`): tenants and projects (task 0.10).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type {
  CancelReason,
  CancelReasonResult,
  DeviceSettings,
  ProjectRow,
  ProjectsService,
  Result,
  TenantRow,
} from "./service.ts";
import { hasIanaShape } from "./timezone.ts";

const STATUS = (m: Messages) =>
  ({
    forbidden: [403, "Forbidden", m.auth.platformAdminOnly],
    not_found: [404, "Not Found", m.common.notFound],
    invalid_timezone: [400, "Bad Request", `body/timezone ${m.common.notIanaZone}`],
  }) as const;

const NAME_TAKEN = (m: Messages) => ({
  tenant: m.projects.tenantNameTaken,
  project: m.projects.projectNameTaken,
});

/** Sends the failure of a service result; the message never carries data of the request. */
function sendFailure(
  reply: FastifyReply,
  result: Exclude<Result<unknown>, { ok: true }>,
  entity: "tenant" | "project",
) {
  const m = messages();
  const [status, error, message] =
    result.reason === "name_taken"
      ? ([409, "Conflict", NAME_TAKEN(m)[entity]] as const)
      : STATUS(m)[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const name = z.string().trim().min(1).max(200);

const timezone = z
  .string({ error: () => messages().projects.timezoneRequired })
  .refine(hasIanaShape, { error: () => messages().common.notIanaZone })
  .meta({ description: "IANA time zone of the project, e.g. Europe/Warsaw (ADR-0003)" });

const Tenant = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** ADR-0003: `archived` — contract ended, users cannot sign in, data is kept. */
    status: z.enum(["active", "archived"]),
    created_at: z.iso.datetime(),
  })
  .meta({ id: "Tenant" });

const CreateTenantRequest = z.object({ name }).meta({ id: "CreateTenantRequest" });

const Project = z
  .object({
    id: z.uuid(),
    tenant_id: z.uuid(),
    name: z.string(),
    /** Slice 0 creates projects in `draft` only; transitions come in slices 1–2 (ADR-0003). */
    status: z.enum(["draft", "active", "archived"]),
    /** IANA name; the default for outlets without coordinates (ADR-0003). */
    timezone: z.string(),
    language: z.string(),
    photo_retention_months: z.number().int(),
    /**
     * «Hide staff names from the client» (ADR-0074 п. 5): the observer sees «Staff member» and no
     * staff filters; changed in the settings «Reports».
     */
    hide_staff_names: z.boolean(),
    /**
     * «Location log» (ADR-0124 п. 9, В6): the admin shows «Day map» only while it is on; changed in
     * `…/location-settings`.
     */
    location_log_enabled: z.boolean(),
    /**
     * «Orders» of the project (RFC-7, ADR-0135): the admin shows «Orders» in the menu only while
     * they are on (ADR-0136 п. 7); changed in `…/order-settings`.
     */
    orders_enabled: z.boolean(),
    created_at: z.iso.datetime(),
  })
  .meta({ id: "Project" });

const CreateProjectRequest = z.object({ name, timezone }).meta({ id: "CreateProjectRequest" });

const ProjectSettings = z
  .object({
    /**
     * «Mark the rest: on shelf» (RFC-4 «Быстрые действия»): the visit screen offers to mark every
     * SKU without an answer as on shelf. Sent to devices in every pull (ADR-0031 п. 8).
     */
    mark_rest_on_shelf: z.boolean(),
    /**
     * A finished visit can be corrected until this many hours after the local midnight that ends
     * the visit day (RFC-4 «Завершение», ADR-0036 п. 7); 0 — until midnight.
     */
    edit_window_hours: z.number().int(),
    /** Local time of the evening reminder about visits not sent, `HH:MM` (ADR-0036 п. 7). */
    sync_reminder_time: z.string(),
    /**
     * «Last price hint» (RFC-4 «Блок по SKU», ADR-0068): under a price field of a SKU the visit
     * screen shows the last price of that SKU in the outlet; never filled in. Off by default.
     */
    price_hint: z.boolean(),
    /**
     * «Messenger» (ADR-0100 п. 8): the apps show «Chats» and the chat routes answer; off — 403 and
     * hidden, the messages stay until their retention. Off in a new project.
     */
    messenger_enabled: z.boolean(),
  })
  .meta({ id: "ProjectSettings" });

const UpdateProjectSettingsRequest = z
  .strictObject({
    mark_rest_on_shelf: z.boolean().optional(),
    edit_window_hours: z.number().int().min(0).max(23).optional(),
    sync_reminder_time: z
      .string()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/, { error: () => messages().projects.notTime })
      .optional(),
    price_hint: z.boolean().optional(),
    messenger_enabled: z.boolean().optional(),
  })
  .meta({ id: "UpdateProjectSettingsRequest" });

const CancelReasonBody = z
  .object({
    id: z.uuid(),
    /** Stable key that visits and reports refer to; never changes. */
    key: z.string(),
    name: z.string(),
    /** A deactivated reason is not offered on phones; visits that have it keep it. */
    active: z.boolean(),
  })
  .meta({ id: "CancelReason" });

const reasonName = z.string().trim().min(1).max(100);

const CreateCancelReasonRequest = z
  .strictObject({
    key: z
      .string()
      .max(50)
      .regex(/^[a-z][a-z0-9_]*$/, {
        error: () => messages().projects.reasonKey,
      }),
    name: reasonName,
  })
  .meta({ id: "CreateCancelReasonRequest" });

const UpdateCancelReasonRequest = z
  .strictObject({ name: reasonName.optional(), active: z.boolean().optional() })
  .meta({ id: "UpdateCancelReasonRequest" });

const CANCEL_REASON_REFUSALS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.projects.settingsForbidden],
    key_taken: [409, "Conflict", `body/key ${m.projects.reasonKeyTaken}`],
    last_active: [409, "Conflict", `body/active ${m.projects.lastActiveReason}`],
  }) as const;

const TenantParams = z.object({ tenantId: z.uuid() });
const ProjectParams = z.object({ projectId: z.uuid() });

const tenantBody = (t: TenantRow) => ({
  id: t.id,
  name: t.name,
  status: t.status,
  created_at: t.createdAt.toISOString(),
});

const settingsBody = (s: DeviceSettings) => ({
  mark_rest_on_shelf: s.markRestOnShelf,
  edit_window_hours: s.editWindowHours,
  sync_reminder_time: s.syncReminderTime,
  price_hint: s.priceHint,
  messenger_enabled: s.messengerEnabled,
});

const reasonBody = (r: CancelReason) => ({ id: r.id, key: r.key, name: r.name, active: r.active });

const projectBody = (p: ProjectRow) => ({
  id: p.id,
  tenant_id: p.tenantId,
  name: p.name,
  status: p.status,
  timezone: p.timezone,
  language: p.language,
  photo_retention_months: p.photoRetentionMonths,
  hide_staff_names: p.hideStaffNames,
  location_log_enabled: p.locationLogEnabled,
  orders_enabled: p.ordersEnabled,
  created_at: p.createdAt.toISOString(),
});

export function adminRoutes(service: ProjectsService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const platformAdmin = auth.guard("admin", { platformAdmin: true });
    const denied = { 401: ErrorResponse, 403: ErrorResponse };

    app.get(
      "/tenants",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "All clients (Platform admin)",
          response: { 200: z.array(Tenant), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.listTenants(currentUser(request));
        if (!result.ok) return sendFailure(reply, result, "tenant");
        return result.value.map(tenantBody);
      },
    );

    app.post(
      "/tenants",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "Create a client in status `active` (Platform admin)",
          body: CreateTenantRequest,
          response: { 201: Tenant, 400: ErrorResponse, ...denied, 409: ErrorResponse },
        },
      },
      async (request, reply) => {
        const result = await service.createTenant(currentUser(request), request.body.name);
        if (!result.ok) return sendFailure(reply, result, "tenant");
        return reply.code(201).send(tenantBody(result.value));
      },
    );

    app.get(
      "/tenants/:tenantId/projects",
      {
        preHandler: signedIn,
        schema: {
          summary: "Projects of a client the user may see: all for Platform admin, else own ones",
          params: TenantParams,
          response: { 200: z.array(Project), 401: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request, reply) => {
        const result = await service.listProjects(currentUser(request), request.params.tenantId);
        if (!result.ok) return sendFailure(reply, result, "project");
        return result.value.map(projectBody);
      },
    );

    app.post(
      "/tenants/:tenantId/projects",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "Create a project of a client in status `draft` (Platform admin)",
          params: TenantParams,
          body: CreateProjectRequest,
          response: {
            201: Project,
            400: ErrorResponse,
            ...denied,
            404: ErrorResponse,
            409: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.createProject(
          currentUser(request),
          request.params.tenantId,
          request.body,
        );
        if (!result.ok) return sendFailure(reply, result, "project");
        return reply.code(201).send(projectBody(result.value));
      },
    );

    app.get(
      "/projects/:projectId",
      {
        preHandler: signedIn,
        schema: {
          summary: "A project the user may see; any other id — 404",
          params: ProjectParams,
          response: { 200: Project, 401: ErrorResponse, 404: ErrorResponse },
        },
      },
      async (request, reply) => {
        const result = await service.getProject(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result, "project");
        return projectBody(result.value);
      },
    );

    const settingsResponse = {
      200: ProjectSettings,
      401: ErrorResponse,
      403: ErrorResponse,
      404: ErrorResponse,
    };
    const sendSettings = (reply: FastifyReply, result: Result<DeviceSettings>) => {
      if (result.ok) return reply.send(settingsBody(result.value));
      if (result.reason === "forbidden") {
        return reply.code(403).send({
          statusCode: 403,
          error: "Forbidden",
          message: messages().projects.settingsForbidden,
        });
      }
      return sendFailure(reply, result, "project");
    };

    app.get(
      "/projects/:projectId/settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "Settings of a project for devices (Platform admin, Project admin)",
          params: ProjectParams,
          response: settingsResponse,
        },
      },
      async (request, reply) =>
        sendSettings(
          reply,
          await service.deviceSettings(currentUser(request), request.params.projectId),
        ),
    );

    app.patch(
      "/projects/:projectId/settings",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change settings of a project for devices; a field left out keeps its value (Platform admin, Project admin)",
          params: ProjectParams,
          body: UpdateProjectSettingsRequest,
          response: { ...settingsResponse, 400: ErrorResponse },
        },
      },
      async (request, reply) => {
        const body = request.body;
        return sendSettings(
          reply,
          await service.deviceSettings(currentUser(request), request.params.projectId, {
            markRestOnShelf: body.mark_rest_on_shelf,
            editWindowHours: body.edit_window_hours,
            syncReminderTime: body.sync_reminder_time,
            priceHint: body.price_hint,
            messengerEnabled: body.messenger_enabled,
          }),
        );
      },
    );

    const sendReason = (reply: FastifyReply, result: CancelReasonResult, created = false) => {
      if (result.ok) return reply.code(created ? 201 : 200).send(reasonBody(result.value));
      const [status, error, message] = CANCEL_REASON_REFUSALS(messages())[result.reason];
      return reply.code(status).send({ statusCode: status, error, message });
    };
    const reasonRefusals = {
      400: ErrorResponse,
      401: ErrorResponse,
      403: ErrorResponse,
      404: ErrorResponse,
      409: ErrorResponse,
    };

    app.get(
      "/projects/:projectId/cancel-reasons",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Cancellation reasons of a project, deactivated too (Platform admin, Project admin)",
          description:
            "Active first, then by name. Phones get the whole list in the settings of a pull (ADR-0036 п. 5).",
          params: ProjectParams,
          response: { ...settingsResponse, 200: z.array(CancelReasonBody) },
        },
      },
      async (request, reply) => {
        const result = await service.cancelReasons(currentUser(request), request.params.projectId);
        if (!result.ok) return sendSettings(reply, result);
        return result.value.map(reasonBody);
      },
    );

    app.post(
      "/projects/:projectId/cancel-reasons",
      {
        preHandler: signedIn,
        schema: {
          summary: "Add a cancellation reason (Platform admin, Project admin)",
          description:
            "The key is unique in the project, deactivated reasons included: taken — 409.",
          params: ProjectParams,
          body: CreateCancelReasonRequest,
          response: { 201: CancelReasonBody, ...reasonRefusals },
        },
      },
      async (request, reply) =>
        sendReason(
          reply,
          await service.createCancelReason(
            currentUser(request),
            request.params.projectId,
            request.body,
          ),
          true,
        ),
    );

    app.patch(
      "/projects/:projectId/cancel-reasons/:reasonId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Rename, deactivate or return a cancellation reason (Platform admin, Project admin)",
          description:
            "A field left out keeps its value; the key never changes. Deactivating the last active reason — 409.",
          params: ProjectParams.extend({ reasonId: z.uuid() }),
          body: UpdateCancelReasonRequest,
          response: { 200: CancelReasonBody, ...reasonRefusals },
        },
      },
      async (request, reply) =>
        sendReason(
          reply,
          await service.updateCancelReason(
            currentUser(request),
            request.params.projectId,
            request.params.reasonId,
            request.body,
          ),
        ),
    );
  };
}
