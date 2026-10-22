// HTTP of `reports` under the admin prefix (`/api/admin/v1`): the field catalog of a project and
// running a report (task 5.4, ADR-0065 п. 10).
import type { ReportFilter, ReportRange } from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { ProjectCatalog } from "./catalog.ts";
import type { ReportFailure, ReportResult, ReportsService } from "./service.ts";

const ProjectParams = z.object({ projectId: z.uuid() });
const ReportParams = ProjectParams.extend({ reportId: z.uuid() });

const FIELD_TYPES = [
  "boolean",
  "number",
  "money",
  "text",
  "select",
  "multiselect",
  "photo",
  "date",
  "daterange",
  "user",
  "outlet",
  "product",
  "visit_status",
  "cancel_reason",
  "integer",
  "percent",
  "seconds",
  "datetime",
] as const;

const ReportField = z
  .object({
    /** `sys.date`, `attr.outlet.chain`, `q.on_shelf`. */
    id: z.string(),
    /** System label, attribute name, or the question label of the latest version that has it. */
    label: z.string(),
    type: z.enum(FIELD_TYPES),
    /** Can group and filter. */
    dimension: z.boolean(),
    /** Can be a metric: a system one without `agg`, a question with one of `aggs`. */
    metric: z.boolean(),
    aggs: z.array(z.string()),
    /** A question of a `per_product` block. */
    per_product: z.boolean(),
    /** A deactivated attribute or a question missing from the current version. */
    archived: z.boolean(),
    /** Options of a select or multiselect question, by key. */
    options: z.record(z.string(), z.string()).nullable(),
  })
  .meta({ id: "ReportField" });

const ReportFields = z
  .object({
    fields: z.array(ReportField),
    /** ISO 4217 code of money metrics: the latest published version; `null` — none published. */
    currency: z.string().nullable(),
  })
  .meta({ id: "ReportFields" });

const RelativeDate = z
  .strictObject({
    relative: z.enum(["today", "last_7_days", "last_30_days", "this_month", "prev_month"]),
  })
  .meta({ id: "ReportRelativeDate", description: "In the project's time zone (ADR-0065 п. 5)" });

const DateOrRelative = z.union([z.iso.date(), RelativeDate]);

const ScreenFields = {
  /** Replaces the value of every condition on `sys.date`; added if there is none. */
  period: z
    .strictObject({ from: DateOrRelative, to: DateOrRelative })
    .optional()
    .meta({ description: "Replaces every condition on sys.date; added if there is none" }),
  /** Replaces the value of every `active_on` (Promo on the chosen date). */
  date: DateOrRelative.optional().meta({ description: "Replaces the value of every active_on" }),
  /** A condition of the definition's filter language, joined by `all`. */
  filters: z
    .record(z.string(), z.unknown())
    .optional()
    .meta({ description: "A ReportDefinition filter (all / any / not / compare), joined by all" }),
};

const ReportRun = z
  .strictObject({
    /** Index of the view of the report: 0 is the main one. */
    view: z.number().int().min(0).max(2).default(0),
    ...ScreenFields,
  })
  .meta({ id: "ReportRun" });

const ReportDefinitionRun = z
  .strictObject({
    /** A ReportDefinition (contracts/report-definition.schema.json). */
    definition: z
      .record(z.string(), z.unknown())
      .meta({ description: "A ReportDefinition (contracts/report-definition.schema.json)" }),
    ...ScreenFields,
  })
  .meta({ id: "ReportDefinitionRun" });

const ReportColumn = z
  .object({
    field: z.string(),
    kind: z.enum(["dimension", "metric"]),
    label: z.string(),
    type: z.enum(FIELD_TYPES),
    /** A date dimension: `day`, `week` (Monday), `month` (the 1st). */
    grain: z.enum(["day", "week", "month"]).nullable(),
    agg: z.string().nullable(),
    /** A money metric: ISO 4217 code. */
    currency: z.string().nullable(),
    /** Labels of the values: options of a question, names of the cancellation reasons. */
    options: z.record(z.string(), z.string()).nullable(),
  })
  .meta({ id: "ReportColumn" });

const ReportResultBody = z
  .object({
    columns: z.array(ReportColumn),
    /**
     * Values in the order of `columns`: dates `YYYY-MM-DD`, times ISO 8601 UTC, ids of users,
     * outlets and SKU (names in `labels`), percents 0–100. A pivot comes as a long list.
     */
    rows: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.null()]))),
    labels: z.record(z.string(), z.string()),
    /** More rows than the limit of the view. */
    truncated: z.boolean(),
  })
  .meta({ id: "ReportResult" });

// `auth` imports this module (account events, ADR-0062 п. 9), so its schemas are read only when
// the routes are built, not at import.
const ReportRefusal = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["report_too_heavy", "report_busy"]),
  })
  .meta({ id: "ReportRefusal" });

const MESSAGES: Record<ReportFailure, [number, string, string]> = {
  not_found: [404, "Not Found", "Not found"],
  forbidden: [403, "Forbidden", "Reports are not available to this role"],
  invalid: [400, "Bad Request", "Invalid report"],
  too_heavy: [
    422,
    "Unprocessable Entity",
    "The report is too heavy: narrow the period or remove a dimension",
  ],
  busy: [429, "Too Many Requests", "Too many heavy reports of the project at once: try again"],
};

function sendFailure(reply: FastifyReply, reason: ReportFailure, message?: string) {
  const [status, error, standard] = MESSAGES[reason];
  const code =
    reason === "too_heavy" ? "report_too_heavy" : reason === "busy" ? "report_busy" : undefined;
  return reply.code(status).send({
    statusCode: status,
    error,
    message: message ?? standard,
    ...(code === undefined ? {} : { code }),
  });
}

const fieldsBody = (c: ProjectCatalog) => ({
  fields: [...c.fields.values()].map((f) => ({
    id: f.id,
    label: f.label,
    type: f.type,
    dimension: f.dimension,
    metric: f.metric,
    aggs: [...f.aggs],
    per_product: f.perProduct,
    archived: f.archived,
    options: f.options ?? null,
  })),
  currency: c.currency ?? null,
});

const resultBody = (r: ReportResult) => ({
  columns: r.columns.map((c) => ({
    field: c.field,
    kind: c.kind,
    label: c.label,
    type: c.type,
    grain: c.grain ?? null,
    agg: c.agg ?? null,
    currency: c.currency ?? null,
    options: c.options ?? null,
  })),
  rows: r.rows,
  labels: r.labels,
  truncated: r.truncated,
});

const screenOf = (b: z.infer<typeof ReportRun> | z.infer<typeof ReportDefinitionRun>) => ({
  period: b.period as ReportRange | undefined,
  date: b.date,
  filters: b.filters as ReportFilter | undefined,
});

const RIGHTS =
  "Platform admin and the Project admin — the whole project; a supervisor — their subtree, whatever the filters; the observer — 403 until task 5.11.";

export function adminRoutes(service: ReportsService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const refusals = {
      400: ErrorResponse,
      401: ErrorResponse,
      403: ErrorResponse,
      404: ErrorResponse,
      422: ReportRefusal,
      429: ReportRefusal,
    };

    app.get(
      "/projects/:projectId/report-fields",
      {
        preHandler: signedIn,
        schema: {
          summary: "The field catalog of reports: system fields, attributes, questions",
          description: `Questions of every published version, the label from the latest one that has the key (RFC-5 «Семантический слой»). ${RIGHTS}`,
          params: ProjectParams,
          response: {
            200: ReportFields,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.catalog(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason, result.message);
        return fieldsBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/reports/:reportId/run",
      {
        preHandler: signedIn,
        schema: {
          summary: "Run one view of a report of the project with the filters of the screen",
          description: `A refused definition or filter — 400 with the path; over 15 s — 422 report_too_heavy; no place for a heavy query within 15 s — 429 report_busy. ${RIGHTS}`,
          params: ReportParams,
          body: ReportRun,
          response: { 200: ReportResultBody, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, reportId } = request.params;
        const result = await service.runReport(
          currentUser(request),
          projectId,
          reportId,
          request.body.view,
          screenOf(request.body),
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason, result.message);
        return resultBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/report-runs",
      {
        preHandler: signedIn,
        schema: {
          summary: "Run a report definition from the request with the filters of the screen",
          description: `For standard report templates and the builder of slice 6; nothing is saved. Refusals as for a stored report. ${RIGHTS}`,
          params: ProjectParams,
          body: ReportDefinitionRun,
          response: { 200: ReportResultBody, ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.runDefinition(
          currentUser(request),
          request.params.projectId,
          request.body.definition,
          screenOf(request.body),
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason, result.message);
        return resultBody(result.value);
      },
    );
  };
}
