// HTTP of `catalog` under the admin prefix (`/api/admin/v1`): outlets of a project, their import
// and the assignment of field workers (task 1.5), the outlet form (task 3.5).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { MAX_TEXT, OUTLET_COLUMNS } from "./outlet-rows.ts";
import type { CatalogService, OutletPage, Result } from "./service.ts";

/** Largest import file; base64 makes the request body a third bigger. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_BASE64 = Math.ceil(MAX_FILE_BYTES / 3) * 4;

/** Outlets one assignment request may touch: a page of the list, with room to spare. */
const MAX_OUTLETS_PER_REQUEST = 1000;

const STATUS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.catalog.forbidden],
    not_field_worker: [400, "Bad Request", `body/user_id ${m.common.notFieldWorker}`],
    unknown_outlet: [400, "Bad Request", `body/outlet_ids ${m.catalog.unknownOutlets}`],
    inactive_outlet: [400, "Bad Request", `body/outlet_ids ${m.catalog.inactiveOutlets}`],
    outlet_not_found: [404, "Not Found", m.common.notFound],
    list_not_found: [404, "Not Found", m.common.notFound],
    list_key_taken: [409, "Conflict", `body/key ${m.catalog.listKeyTaken}`],
    outlet_code_taken: [409, "Conflict", `body/external_code ${m.catalog.outletCodeTaken}`],
  }) as const;

export function sendFailure(reply: FastifyReply, result: Exclude<Result<unknown>, { ok: true }>) {
  if (result.reason === "invalid_file" || result.reason === "invalid_outlet") {
    return reply.code(400).send({ statusCode: 400, error: "Bad Request", message: result.message });
  }
  const [status, error, message] = STATUS(messages())[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

export const ProjectParams = z.object({ projectId: z.uuid() });

const OutletParams = z.object({ projectId: z.uuid(), outletId: z.uuid() });

const FieldWorker = z.object({ id: z.uuid(), name: z.string() }).meta({ id: "FieldWorker" });

const Outlet = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    /** Name for customers (RFC-7): shown next to the name in orders; null — none. */
    public_name: z.string().nullable(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    region: z.string().nullable(),
    chain: z.string().nullable(),
    channel: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    geofence_radius_m: z.number().int().nullable(),
    /** IANA name: from the file, else by the coordinates, else the project's (ADR-0003). */
    timezone: z.string(),
    /** Extra columns of the import by attribute key. */
    attributes: z.record(z.string(), z.string()),
    active: z.boolean(),
    /** Field workers with an active assignment. */
    assignees: z.array(FieldWorker),
  })
  .meta({ id: "Outlet" });

const text = z.string().max(MAX_TEXT);
const optionalText = text.nullable().optional();

/** Fields of the outlet form (task 3.5); the same limits as the columns of an outlet file. */
const outletFields = {
  name: text,
  public_name: optionalText,
  address: optionalText,
  city: optionalText,
  region: optionalText,
  chain: optionalText,
  channel: optionalText,
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  geofence_radius_m: z.number().int().min(1).max(100_000).nullable().optional(),
  /** IANA name; empty or `null` — by the coordinates, else the project's (ADR-0003). */
  timezone: z.string().max(64).nullable().optional(),
  /** Extra fields by attribute key; an empty value removes the attribute. */
  attributes: z.record(text.min(1), text).optional(),
  active: z.boolean().optional(),
};

const CreateOutletRequest = z.strictObject({ external_code: text, ...outletFields }).meta({
  id: "CreateOutletRequest",
  description:
    "A new outlet: external_code and name are required; a field left out is empty. timezone left out — by the coordinates, else the project's.",
});

const UpdateOutletRequest = z
  .strictObject({ external_code: text.optional(), ...outletFields, name: text.optional() })
  .meta({
    id: "UpdateOutletRequest",
    description:
      "A field left out keeps its value, null or an empty text clears it. latitude and longitude go together. timezone left out — kept unless the coordinates change; null — by the coordinates, else the project's. attributes is the whole set: a key left out is removed. active: false deactivates, true returns the outlet.",
  });

const OutletPageBody = z
  .object({ total: z.number().int(), outlets: z.array(Outlet) })
  .meta({ id: "OutletPage" });

const OutletQuery = z.object({
  search: z.string().max(200).optional(),
  /** `true` — only active outlets without an assigned field worker. */
  unassigned: z.enum(["true", "false"]).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** The fields of every import request: the file, base64-encoded. */
export const importFile = {
  /** `csv` — UTF-8, delimiter `,`, `;` or tab; `xlsx` — the first worksheet. */
  format: z.enum(["csv", "xlsx"]),
  /** The file, base64-encoded; at most 10 MB before encoding. */
  content_base64: z.string().min(1).max(MAX_BASE64),
};

const ImportOutletsRequest = z.object(importFile).meta({
  id: "ImportOutletsRequest",
  description: `Known columns (the header row; case and spaces ignored): ${OUTLET_COLUMNS.join(", ")}. Any other column is an outlet attribute named by its header.`,
});

export const ImportRowError = z
  .object({
    /** Row of the file; the header is row 1. */
    row: z.number().int(),
    column: z.string().optional(),
    code: z.enum([
      "required",
      "duplicate_code",
      "invalid_number",
      "invalid_coordinates",
      "invalid_radius",
      "invalid_timezone",
      "invalid_active",
      "too_long",
      "unknown_product",
      "unknown_outlet",
      "unknown_attribute",
      "outlet_with_attributes",
    ]),
    message: z.string(),
  })
  .meta({
    id: "ImportRowError",
    description:
      "One enum for every import of the catalog: unknown_product, unknown_outlet, unknown_attribute and outlet_with_attributes come only from SKU list files.",
  });

const ImportOutletsResult = z
  .object({
    created: z.number().int(),
    updated: z.number().int(),
    /** Rows matching a stored outlet exactly: not written. */
    unchanged: z.number().int(),
    /** Skipped rows; the other rows are imported. */
    errors: z.array(ImportRowError),
  })
  .meta({ id: "ImportOutletsResult" });

const outletIds = z.array(z.uuid()).min(1).max(MAX_OUTLETS_PER_REQUEST);

const AssignRequest = z
  .object({ user_id: z.uuid(), outlet_ids: outletIds })
  .meta({ id: "AssignRequest" });

const UnassignRequest = z.object({ outlet_ids: outletIds }).meta({ id: "UnassignRequest" });

const AssignmentResult = z
  .object({
    /** Outlets whose assignments changed; already assigned (or unassigned) ones are not counted. */
    changed: z.number().int(),
  })
  .meta({ id: "AssignmentResult" });

export const outletBody = (o: OutletPage["outlets"][number]) => ({
  id: o.id,
  external_code: o.externalCode,
  name: o.name,
  public_name: o.publicName,
  address: o.address,
  city: o.city,
  region: o.region,
  chain: o.chain,
  channel: o.channel,
  latitude: o.latitude,
  longitude: o.longitude,
  geofence_radius_m: o.geofenceRadiusM,
  timezone: o.timezone,
  attributes: o.attributes,
  active: o.active,
  assignees: o.assignees,
});

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** The file of an import request, or why it cannot be read. */
export function decodeFile(content_base64: string): Result<Buffer> {
  if (!BASE64.test(content_base64)) {
    return {
      ok: false,
      reason: "invalid_file",
      message: `body/content_base64 ${messages().file.notBase64}`,
    };
  }
  const content = Buffer.from(content_base64, "base64");
  if (content.length > MAX_FILE_BYTES) {
    return { ok: false, reason: "invalid_file", message: messages().file.tooLarge(10) };
  }
  return { ok: true, value: content };
}

export function adminRoutes(service: CatalogService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const denied = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/outlets",
      {
        preHandler: signedIn,
        schema: {
          summary: "Outlets of a project, by code (Platform admin, Project admin)",
          params: ProjectParams,
          querystring: OutletQuery,
          response: { 200: OutletPageBody, ...denied },
        },
      },
      async (request, reply) => {
        const { search, unassigned, offset, limit } = request.query;
        const result = await service.listOutlets(currentUser(request), request.params.projectId, {
          search,
          unassigned: unassigned === "true",
          offset,
          limit,
        });
        if (!result.ok) return sendFailure(reply, result);
        return { total: result.value.total, outlets: result.value.outlets.map(outletBody) };
      },
    );

    app.post(
      "/projects/:projectId/outlets/import",
      {
        preHandler: signedIn,
        bodyLimit: MAX_BASE64 + 1024,
        schema: {
          summary:
            "Import outlets from CSV or XLSX: upsert by external_code, extra columns become attributes",
          params: ProjectParams,
          body: ImportOutletsRequest,
          response: { 200: ImportOutletsResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const { format, content_base64 } = request.body;
        const content = decodeFile(content_base64);
        if (!content.ok) return sendFailure(reply, content);
        const result = await service.importOutlets(currentUser(request), request.params.projectId, {
          format,
          content: content.value,
        });
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    app.get(
      "/projects/:projectId/outlets/:outletId",
      {
        preHandler: signedIn,
        schema: {
          summary: "One outlet of a project (Platform admin, Project admin)",
          params: OutletParams,
          response: { 200: Outlet, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, outletId } = request.params;
        const result = await service.outlet(currentUser(request), projectId, outletId);
        if (!result.ok) return sendFailure(reply, result);
        return outletBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/outlets",
      {
        preHandler: signedIn,
        schema: {
          summary: "Create an outlet (Platform admin, Project admin)",
          params: ProjectParams,
          body: CreateOutletRequest,
          response: { 201: Outlet, 400: ErrorResponse, 409: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.createOutlet(
          currentUser(request),
          request.params.projectId,
          request.body,
        );
        if (!result.ok) return sendFailure(reply, result);
        return reply.code(201).send(outletBody(result.value));
      },
    );

    app.patch(
      "/projects/:projectId/outlets/:outletId",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Change, deactivate or return an outlet; a field left out keeps its value (Platform admin, Project admin)",
          params: OutletParams,
          body: UpdateOutletRequest,
          response: { 200: Outlet, 400: ErrorResponse, 409: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, outletId } = request.params;
        const result = await service.updateOutlet(
          currentUser(request),
          projectId,
          outletId,
          request.body,
        );
        if (!result.ok) return sendFailure(reply, result);
        return outletBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/field-workers",
      {
        preHandler: signedIn,
        schema: {
          summary: "Field workers of a project, to assign to outlets",
          params: ProjectParams,
          response: { 200: z.array(FieldWorker), ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.fieldWorkers(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    app.post(
      "/projects/:projectId/assignments",
      {
        preHandler: signedIn,
        schema: {
          summary: "Assign a field worker of the project to outlets",
          params: ProjectParams,
          body: AssignRequest,
          response: { 200: AssignmentResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.assign(
          currentUser(request),
          request.params.projectId,
          request.body.user_id,
          request.body.outlet_ids,
        );
        if (!result.ok) return sendFailure(reply, result);
        return { changed: result.value };
      },
    );

    app.post(
      "/projects/:projectId/assignments/remove",
      {
        preHandler: signedIn,
        schema: {
          summary: "Remove every assignment of the outlets",
          params: ProjectParams,
          body: UnassignRequest,
          response: { 200: AssignmentResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.unassign(
          currentUser(request),
          request.params.projectId,
          request.body.outlet_ids,
        );
        if (!result.ok) return sendFailure(reply, result);
        return { changed: result.value };
      },
    );
  };
}
