// HTTP of `access-log` under the admin prefix (`/api/admin/v1`): the Access log page of Platform
// admin and its CSV statement for a client (task 7.3, slice 7 В5). Platform admin only.
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import { type Auth, ErrorResponse } from "../auth/index.ts";
import { entriesCsv } from "./csv.ts";
import type { Entry, EntryFilter } from "./repository.ts";

/** Rows of one page of the list. */
export const PAGE_SIZE = 100;
/** Rows of one CSV statement; more — narrow the period (a statement for a client is far smaller). */
export const CSV_MAX_ROWS = 100_000;

export interface AccessLogReader {
  list(filter: EntryFilter, page: { limit: number; after?: string | undefined }): Promise<Entry[]>;
  admins(): Promise<{ id: string; name: string; email: string }[]>;
}

const AccessLogEntry = z
  .object({
    id: z.uuid(),
    at: z.iso.datetime(),
    /** Empty: the request of a connector with the API key of a project (`api_key`). */
    user: z
      .object({ id: z.uuid(), name: z.string().nullable(), email: z.string().nullable() })
      .nullable(),
    /** The API key of a connector's request (ADR-0132 п. 5); empty — a Platform admin's request. */
    api_key: z
      .object({
        id: z.uuid(),
        prefix: z
          .string()
          .meta({ description: "First characters of the key, e.g. `sfa_AbCd1234`" }),
      })
      .nullable(),
    tenant: z.object({
      id: z.uuid(),
      /** Empty: the client is gone (its data deleted on request), the row stays. */
      name: z.string().nullable(),
    }),
    /** Empty: the request worked at the level of the client (its projects, its users). */
    project: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
    method: z.string(),
    route: z.string().meta({ description: "Route template, without ids or query" }),
    status: z
      .number()
      .int()
      .nullable()
      .meta({ description: "HTTP status of the response; empty — not recorded" }),
    request_id: z.string(),
  })
  .meta({ id: "AccessLogEntry" });

const AccessLogPage = z
  .object({
    items: z.array(AccessLogEntry),
    /** Pass as `after` for the next page; empty — no more rows. */
    next_cursor: z.uuid().nullable(),
  })
  .meta({ id: "AccessLogPage" });

const PlatformAdmin = z
  .object({ id: z.uuid(), name: z.string(), email: z.string() })
  .meta({ id: "PlatformAdmin" });

const Filter = z.object({
  user_id: z.uuid().optional().meta({ description: "Platform admin who accessed" }),
  tenant_id: z.uuid().optional().meta({ description: "Client whose data was accessed" }),
  from: z.iso.datetime({ offset: true }).optional().meta({ description: "Inclusive" }),
  to: z.iso.datetime({ offset: true }).optional().meta({ description: "Exclusive" }),
});

const ListQuery = Filter.extend({
  after: z.uuid().optional().meta({ description: "`next_cursor` of the previous page" }),
});

const filterOf = (q: z.infer<typeof Filter>): EntryFilter => ({
  userId: q.user_id,
  tenantId: q.tenant_id,
  from: q.from === undefined ? undefined : new Date(q.from),
  to: q.to === undefined ? undefined : new Date(q.to),
});

const entryBody = (e: Entry): z.infer<typeof AccessLogEntry> => ({
  id: e.id,
  at: e.at.toISOString(),
  user: e.user,
  api_key: e.apiKey,
  tenant: e.tenant,
  project: e.project,
  method: e.method,
  route: e.route,
  status: e.status,
  request_id: e.requestId,
});

export function adminRoutes(reader: AccessLogReader, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const platformAdmin = auth.guard("admin", { platformAdmin: true });
    const denied = { 401: ErrorResponse, 403: ErrorResponse };

    app.get(
      "/access-log",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "Access of Platform admins to client data, newest first (Platform admin)",
          querystring: ListQuery,
          response: { 200: AccessLogPage, 400: ErrorResponse, ...denied },
        },
      },
      async (request) => {
        const rows = await reader.list(filterOf(request.query), {
          limit: PAGE_SIZE + 1,
          after: request.query.after,
        });
        const items = rows.slice(0, PAGE_SIZE);
        const last = items.at(-1);
        return {
          items: items.map(entryBody),
          next_cursor: rows.length > PAGE_SIZE && last ? last.id : null,
        };
      },
    );

    app.get(
      "/access-log/export",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "The rows of the filter as CSV (UTF-8, `,`): a statement for a client",
          querystring: Filter,
          response: {
            200: {
              description: "CSV file",
              content: { "text/csv": { schema: z.string() } },
            },
            400: ErrorResponse,
            ...denied,
            422: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const rows = await reader.list(filterOf(request.query), { limit: CSV_MAX_ROWS + 1 });
        if (rows.length > CSV_MAX_ROWS) {
          return reply.code(422).send({
            statusCode: 422,
            error: "Unprocessable Entity",
            message: messages().accessLog.tooManyRows(CSV_MAX_ROWS),
          });
        }
        return reply
          .type("text/csv; charset=utf-8")
          .header("content-disposition", 'attachment; filename="access-log.csv"')
          .send(entriesCsv(rows));
      },
    );

    app.get(
      "/access-log/admins",
      {
        preHandler: platformAdmin,
        schema: {
          summary: "Platform admins, for the filter of the Access log",
          response: { 200: z.array(PlatformAdmin), ...denied },
        },
      },
      () => reader.admins(),
    );
  };
}
