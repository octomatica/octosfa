// HTTP of exports under the admin prefix (`/api/admin/v1`, task 5.9, ADR-0076 п. 4): create an
// export of a report to Excel or of photos to ZIP, its state, the user's exports of 7 days, and a
// download link.
import type { ReportFilter, ReportRange } from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { OrderExports } from "../orders/index.ts";
import {
  EXPORT_MAX_ACTIVE,
  type ExportEntry,
  type ExportFailure,
  type ReportExports,
} from "./exports.ts";
import { ScreenFields } from "./routes.ts";

const ProjectParams = z.object({ projectId: z.uuid() });
const ExportParams = ProjectParams.extend({ exportId: z.uuid() });

const RIGHTS =
  "Who may run the project's reports (Platform admin, the Project admin, a supervisor — their subtree; the client observer — the reports for the client, as they see them: without hidden fields and, in a ZIP, without photos of tasks, ADR-0074). Only the user who created an export sees it: another user's, project's or client's export is 404, and so is one older than 7 days.";

export function exportRoutes(
  exports: ReportExports,
  auth: Auth,
  orderFilter: OrderExports["filter"],
): FastifyPluginAsyncZod {
  // Built with the routes: `auth` imports this module (see routes.ts).
  const CreateExcelExport = z.strictObject({
    kind: z.literal("excel"),
    report_id: z.uuid(),
    ...ScreenFields,
  });
  const CreateZipExport = z.strictObject({
    kind: z.literal("zip"),
    /** Visit day (the outlet's local date), inclusive — as the photo report. */
    from: z.iso.date(),
    to: z.iso.date(),
    chain: z.string().min(1).max(200).optional(),
    outlet_id: z.uuid().optional(),
    user_id: z.uuid().optional(),
    question_key: z.string().min(1).max(100).optional(),
    product_id: z.uuid().optional(),
  });
  /** The orders of the admin list by its filters (task O.10, ADR-0136). */
  const CreateOrdersExport = z
    .strictObject({ kind: z.literal("orders"), ...orderFilter.fields })
    .refine(orderFilter.valid, { path: ["to"], error: () => messages().common.toBeforeFrom });
  const CreateExportRequest = z
    .discriminatedUnion("kind", [CreateExcelExport, CreateZipExport, CreateOrdersExport])
    .meta({ id: "CreateExportRequest" });

  const ReportExport = z
    .object({
      id: z.uuid(),
      /**
       * `excel` — every view of a report, a sheet each; `zip` — photos of the photo report;
       * `orders` — the orders of the admin list and their lines (task O.10).
       */
      kind: z.enum(["excel", "zip", "orders"]),
      status: z.enum(["queued", "running", "done", "failed"]),
      /** The report title (or «Photos» with the period) and the day. */
      title: z.string(),
      /** Name the file is saved under. */
      file_name: z.string(),
      /** Rows (Excel) or photos (ZIP) written so far. */
      done: z.number().int(),
      /** Photos of a ZIP; `null` for Excel, whose rows are known only at the end. */
      total: z.number().int().nullable(),
      /** 0–100 for a ZIP; `null` for Excel until it is done. */
      progress: z.number().int().min(0).max(100).nullable(),
      size_bytes: z.number().int().nullable(),
      /**
       * Why it failed: `too_many_rows` (over 1,000,000 rows — narrow the period), `too_heavy`
       * (over 10 minutes), `failed` (anything else).
       */
      error: z.string().nullable(),
      created_at: z.iso.datetime(),
      finished_at: z.iso.datetime().nullable(),
      /** The file is deleted then (7 days); the export leaves the list. */
      expires_at: z.iso.datetime(),
      /** A download link was given: the header badge counts ready exports without one. */
      downloaded: z.boolean(),
    })
    .meta({ id: "ReportExport" });

  const ExportLink = z
    .object({
      /** Presigned GET of the file; saves it as `file_name`. */
      url: z.string(),
      /** 24 hours, never past the export's `expires_at`. */
      expires_at: z.iso.datetime(),
    })
    .meta({ id: "ExportLink" });

  const ExportRefusal = z
    .object({
      statusCode: z.number().int(),
      error: z.string(),
      message: z.string(),
      code: z.enum([
        "report_not_configured",
        "export_too_many_photos",
        "export_no_photos",
        "export_not_ready",
        "export_too_many_active",
      ]),
      missing_params: z.array(z.string()).optional(),
    })
    .meta({ id: "ExportRefusal" });

  const MESSAGES = (m: Messages): Record<ExportFailure, [number, string, string, string?]> => ({
    not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.reports.forbidden],
    not_configured: [409, "Conflict", m.reports.notConfigured, "report_not_configured"],
    invalid: [400, "Bad Request", m.reports.invalidExport],
    too_heavy: [422, "Unprocessable Entity", m.reports.exportTooHeavy],
    busy: [429, "Too Many Requests", m.reports.exportBusy],
    too_many_photos: [
      422,
      "Unprocessable Entity",
      m.reports.tooManyPhotos,
      "export_too_many_photos",
    ],
    no_photos: [422, "Unprocessable Entity", m.reports.noPhotos, "export_no_photos"],
    not_ready: [409, "Conflict", m.reports.notReady, "export_not_ready"],
    no_storage: [503, "Service Unavailable", m.photos.storageUnavailable],
    too_many_active: [
      429,
      "Too Many Requests",
      m.reports.tooManyActive(EXPORT_MAX_ACTIVE),
      "export_too_many_active",
    ],
  });

  const send = (
    reply: FastifyReply,
    failure: {
      reason: ExportFailure;
      message?: string | undefined;
      missing?: string[] | undefined;
    },
  ) => {
    const [status, error, standard, code] = MESSAGES(messages())[failure.reason];
    return reply.code(status).send({
      statusCode: status,
      error,
      message: failure.message ?? standard,
      ...(code === undefined ? {} : { code }),
      ...(failure.missing === undefined ? {} : { missing_params: failure.missing }),
    });
  };

  const body = (e: ExportEntry): z.infer<typeof ReportExport> => ({
    id: e.id,
    kind: e.kind,
    status: e.status,
    title: e.title,
    file_name: e.fileName,
    done: e.done,
    total: e.total,
    progress:
      e.status === "done"
        ? 100
        : e.total === null || e.total === 0
          ? null
          : Math.min(100, Math.floor((e.done / e.total) * 100)),
    size_bytes: e.sizeBytes,
    error: e.error,
    created_at: e.createdAt.toISOString(),
    finished_at: e.finishedAt?.toISOString() ?? null,
    expires_at: e.expiresAt.toISOString(),
    downloaded: e.downloaded,
  });

  return async (app) => {
    const signedIn = auth.guard("admin");
    const common = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.post(
      "/projects/:projectId/exports",
      {
        preHandler: signedIn,
        schema: {
          summary: "Export a report to Excel or photos to a ZIP archive, in the background",
          description: `Excel: every view of a stored report with the screen's filters, a sheet each in the order of the screen (the photo feed has none), up to 1,000,000 rows in all (RFC-5). ZIP: photos of the photo report's filters, up to 2000 — more is 422 export_too_many_photos, none is 422 export_no_photos. Orders: the orders of the admin list by its filters (sheets «Orders» and «Lines»), who sees them as in the list (task O.10). At most ${EXPORT_MAX_ACTIVE} exports of the user in the project are queued or running at once — another is 429 export_too_many_active. A refused definition — 400; a report whose question is not chosen — 409 report_not_configured. Without photo storage — 503. Poll \`GET …/exports/{exportId}\` for progress. ${RIGHTS}`,
          params: ProjectParams,
          body: CreateExportRequest,
          response: {
            202: ReportExport,
            400: ErrorResponse,
            ...common,
            409: ExportRefusal,
            422: ExportRefusal,
            429: ExportRefusal,
            503: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const b = request.body;
        const result = await exports.create(
          currentUser(request),
          request.params.projectId,
          b.kind === "excel"
            ? {
                kind: "excel",
                reportId: b.report_id,
                screen: {
                  period: b.period as ReportRange | undefined,
                  date: b.date,
                  filters: b.filters as ReportFilter | undefined,
                },
              }
            : b.kind === "orders"
              ? {
                  kind: "orders",
                  filter: {
                    from: b.from,
                    to: b.to,
                    outlet: b.outlet,
                    userId: b.user_id,
                    transfer: b.transfer_status,
                  },
                }
              : {
                  kind: "zip",
                  filter: {
                    from: b.from,
                    to: b.to,
                    chain: b.chain,
                    outletId: b.outlet_id,
                    userId: b.user_id,
                    questionKey: b.question_key,
                    productId: b.product_id,
                  },
                },
          request.log,
        );
        if (!result.ok) return send(reply, result);
        return reply.code(202).send(body(result.value));
      },
    );

    app.get(
      "/projects/:projectId/exports",
      {
        preHandler: signedIn,
        schema: {
          summary: "The user's own exports of the project in the last 7 days, newest first",
          description: RIGHTS,
          params: ProjectParams,
          response: { 200: z.array(ReportExport), ...common },
        },
      },
      async (request, reply) => {
        const result = await exports.list(currentUser(request), request.params.projectId);
        if (!result.ok) return send(reply, result);
        return result.value.map(body);
      },
    );

    app.get(
      "/projects/:projectId/exports/:exportId",
      {
        preHandler: signedIn,
        schema: {
          summary: "One own export: its state and progress",
          description: RIGHTS,
          params: ExportParams,
          response: { 200: ReportExport, ...common },
        },
      },
      async (request, reply) => {
        const { projectId, exportId } = request.params;
        const result = await exports.get(currentUser(request), projectId, exportId);
        if (!result.ok) return send(reply, result);
        return body(result.value);
      },
    );

    app.post(
      "/projects/:projectId/exports/:exportId/download",
      {
        preHandler: signedIn,
        schema: {
          summary: "A download link of a finished export, presigned for 24 hours",
          description: `Not finished yet or failed — 409 export_not_ready. The first link marks the export downloaded. Without photo storage — 503. ${RIGHTS}`,
          params: ExportParams,
          response: { 200: ExportLink, ...common, 409: ExportRefusal, 503: ErrorResponse },
        },
      },
      async (request, reply) => {
        const { projectId, exportId } = request.params;
        const result = await exports.download(currentUser(request), projectId, exportId);
        if (!result.ok) return send(reply, result);
        return { url: result.value.url, expires_at: result.value.expiresAt.toISOString() };
      },
    );
  };
}
