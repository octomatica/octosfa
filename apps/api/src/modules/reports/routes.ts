// HTTP of `reports` under the admin prefix (`/api/admin/v1`): the field catalog of a project and
// running a report (task 5.4, ADR-0065 п. 10); the list of reports and the settings «Reports»
// (task 5.5, ADR-0066).
import {
  REPORT_TEMPLATE_PARAMS,
  type ReportFilter,
  type ReportRange,
  type TemplateParam as TemplateParamKey,
} from "@sfa/config";
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import type { ProjectCatalog } from "./catalog.ts";
import { type AttentionItem, HOME_TILES, type HomeChart, type ProjectHome } from "./home.ts";
import type {
  ReportEntry,
  ReportFailure,
  ReportResult,
  ReportSettings,
  ReportsService,
} from "./service.ts";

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
  "question",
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

export const ScreenFields = {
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

/** «Answers» only (ADR-0087 п. 5): the page after the one whose `next_cursor` this is. */
const cursor = z
  .string()
  .min(1)
  .max(1000)
  .optional()
  .meta({ description: "«Answers» only: next_cursor of the previous page" });

const ReportRun = z
  .strictObject({
    /** Index of the view of the report: 0 is the main one. */
    view: z.number().int().min(0).max(2).default(0),
    ...ScreenFields,
    cursor,
  })
  .meta({ id: "ReportRun" });

const ReportDefinitionRun = z
  .strictObject({
    /** A ReportDefinition (contracts/report-definition.schema.json). */
    definition: z
      .record(z.string(), z.unknown())
      .meta({ description: "A ReportDefinition (contracts/report-definition.schema.json)" }),
    ...ScreenFields,
    cursor,
  })
  .meta({ id: "ReportDefinitionRun" });

const ReportColumn = z
  .object({
    field: z.string(),
    kind: z.enum(["dimension", "metric"]),
    label: z.string(),
    /** `answer` — the value of «Answers»: text read by the type of its row (ADR-0087 п. 4). */
    type: z.enum([...FIELD_TYPES, "answer"]),
    /** A date dimension: `day`, `week` (Monday), `month` (the 1st). */
    grain: z.enum(["day", "week", "month"]).nullable(),
    agg: z.string().nullable(),
    /** A money metric: ISO 4217 code. */
    currency: z.string().nullable(),
    /** Labels of the values: options of a question, names of the cancellation reasons. */
    options: z.record(z.string(), z.string()).nullable(),
    /** Data of the row, not a column to show (`answer.type`, `answer.visit` of «Answers»). */
    hidden: z.boolean(),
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
    /** More rows than the limit of the view (of the page, for «Answers»). */
    truncated: z.boolean(),
    /** «Answers»: the cursor of the next page; `null` — no more rows, or a view without pages. */
    next_cursor: z.string().nullable(),
  })
  .meta({ id: "ReportResult" });

const TemplateParam = z.enum(REPORT_TEMPLATE_PARAMS as [TemplateParamKey, ...TemplateParamKey[]]);

const ReportListEntry = z
  .object({
    id: z.uuid(),
    /** Key of the standard template; `null` — an own report (slice 6). */
    template_key: z.string().nullable(),
    title: z.string(),
    /** The observer will see it (task 5.11). */
    visible_to_client: z.boolean(),
    /**
     * Parameters chosen in the settings «Reports» that the report still waits for; not empty —
     * the screen says «choose the question in the settings», running it is 409.
     */
    missing_params: z.array(TemplateParam),
    /** The ReportDefinitions, the main one first; with `{{param}}` placeholders while not configured. */
    views: z.array(z.record(z.string(), z.unknown())),
  })
  .meta({ id: "ReportListEntry" });

const ReportParamSetting = z
  .object({
    /** The chosen question key or SKU attribute key; `null` — none. */
    key: z.string().nullable(),
    /** Label of the question or name of the attribute; `null` — none chosen. */
    label: z.string().nullable(),
    /** What can be chosen: fitting questions of the current version, or own SKU attributes. */
    candidates: z.array(z.object({ key: z.string(), label: z.string() })),
  })
  .meta({ id: "ReportParamSetting" });

const ReportSettingsBody = z
  .object({
    availability: ReportParamSetting,
    price: ReportParamSetting,
    rrp: ReportParamSetting,
    promo: ReportParamSetting,
    /**
     * «Hide staff names from the client» (ADR-0074 п. 5): the observer sees no staff and supervisor
     * fields in reports and «Staff member» instead of a name in photos and visits.
     */
    hide_staff_names: z.boolean(),
  })
  .meta({ id: "ReportSettings" });

const paramKey = z.string().min(1).max(200).nullable().optional();

const UpdateReportSettingsRequest = z
  .strictObject({
    /** A yes/no question of a per-SKU block. */
    availability: paramKey,
    /** A money question of a per-SKU block. */
    price: paramKey,
    /** An own SKU attribute with the recommended price; `null` — prices without the deviation. */
    rrp: paramKey,
    /** A date range question outside per-SKU blocks. */
    promo: paramKey,
    /** «Hide staff names from the client» (ADR-0074 п. 5). */
    hide_staff_names: z.boolean().optional(),
  })
  .meta({ id: "UpdateReportSettingsRequest" });

const HomePeriod = z.object({ from: z.iso.date(), to: z.iso.date() });
const HomeState = z.enum(["ok", "not_configured", "unavailable"]);

const HomeTile = z
  .object({
    key: z.enum(HOME_TILES),
    /** The standard report the tile opens with the period `this_month`. */
    report_id: z.uuid().nullable(),
    /** Current month up to today: a percent 0–100 or a count; `null` — no data or not available. */
    value: z.number().nullable(),
    /** The same days of the previous month. */
    previous: z.number().nullable(),
    /** `not_configured` — the question of the report is not chosen; `unavailable` — refused (busy). */
    state: HomeState,
  })
  .meta({ id: "HomeTile" });

const HomeChartBody = z
  .object({
    report_id: z.uuid().nullable(),
    period: HomePeriod,
    /** Days (every day of the period) or weeks (their Monday). */
    points: z.array(z.object({ date: z.iso.date(), value: z.number().nullable() })),
    state: HomeState,
  })
  .meta({ id: "HomeChart" });

const AttentionItemBody = z
  .discriminatedUnion("kind", [
    z.object({
      kind: z.literal("no_sync"),
      user_id: z.uuid(),
      name: z.string(),
      /** `null` — never synchronised. */
      last_sync_at: z.iso.datetime().nullable(),
    }),
    z.object({
      kind: z.literal("task_overdue"),
      task_id: z.uuid(),
      assignee_id: z.uuid(),
      assignee_name: z.string(),
      outlet_id: z.uuid(),
      outlet_name: z.string(),
      due_date: z.iso.date(),
    }),
    z.object({
      kind: z.literal("oos_growth"),
      product_id: z.uuid(),
      name: z.string(),
      /** OOS of the last 7 days, 0–100. */
      share: z.number(),
      /** OOS of the 7 days before, 0–100. */
      previous: z.number(),
    }),
  ])
  .meta({ id: "AttentionItem" });

const ProjectHomeBody = z
  .object({
    /** Today in the project's time zone. */
    today: z.iso.date(),
    /** From the 1st of the month to today. */
    period: HomePeriod,
    /** The same days of the previous month. */
    previous_period: HomePeriod,
    /** Plan completion, OOS, visits, photos — in this order. */
    tiles: z.array(HomeTile),
    visits_by_day: HomeChartBody,
    oos_by_week: HomeChartBody,
    attention: z.object({
      /** Staff without a sync, overdue tasks, SKU with OOS growth — in this order, up to 100 each. */
      items: z.array(AttentionItemBody),
      /** The OOS rule: `not_configured` — no availability question; `unavailable` — refused. */
      oos_state: HomeState,
      /** «Availability (OOS)»: an OOS row opens it for `oos_period`. */
      oos_report_id: z.uuid().nullable(),
      oos_period: HomePeriod,
      /** «Team activity»: a sync row opens it for the user, today. */
      activity_report_id: z.uuid().nullable(),
    }),
  })
  .meta({ id: "ProjectHome" });

const chartBody = (c: HomeChart) => ({
  report_id: c.reportId,
  period: c.period,
  points: c.points,
  state: c.state,
});

function attentionBody(i: AttentionItem): z.infer<typeof AttentionItemBody> {
  switch (i.kind) {
    case "no_sync":
      return { kind: i.kind, user_id: i.userId, name: i.name, last_sync_at: i.lastSyncAt };
    case "task_overdue":
      return {
        kind: i.kind,
        task_id: i.taskId,
        assignee_id: i.assigneeId,
        assignee_name: i.assigneeName,
        outlet_id: i.outletId,
        outlet_name: i.outletName,
        due_date: i.dueDate,
      };
    case "oos_growth":
      return {
        kind: i.kind,
        product_id: i.productId,
        name: i.name,
        share: i.share,
        previous: i.previous,
      };
  }
}

const homeBody = (h: ProjectHome): z.infer<typeof ProjectHomeBody> => ({
  today: h.today,
  period: h.period,
  previous_period: h.previousPeriod,
  tiles: h.tiles.map((t) => ({
    key: t.key,
    report_id: t.reportId,
    value: t.value,
    previous: t.previous,
    state: t.state,
  })),
  visits_by_day: chartBody(h.visitsByDay),
  oos_by_week: chartBody(h.oosByWeek),
  attention: {
    items: h.attention.items.map(attentionBody),
    oos_state: h.attention.oosState,
    oos_report_id: h.attention.oosReportId,
    oos_period: h.attention.oosPeriod,
    activity_report_id: h.attention.activityReportId,
  },
});

// `auth` imports this module (account events, ADR-0062 п. 9), so its schemas are read only when
// the routes are built, not at import.
const ReportRefusal = z
  .object({
    statusCode: z.number().int(),
    error: z.string(),
    message: z.string(),
    code: z.enum(["report_too_heavy", "report_busy", "report_not_configured"]),
    /** `report_not_configured`: parameters to choose in the settings «Reports». */
    missing_params: z.array(TemplateParam).optional(),
  })
  .meta({ id: "ReportRefusal" });

const MESSAGES: Record<ReportFailure, [number, string, string]> = {
  not_found: [404, "Not Found", "Not found"],
  forbidden: [403, "Forbidden", "Reports are not available to this role"],
  not_configured: [409, "Conflict", "Choose the question of the report in the project settings"],
  invalid: [400, "Bad Request", "Invalid report"],
  too_heavy: [
    422,
    "Unprocessable Entity",
    "The report is too heavy: narrow the period or remove a dimension",
  ],
  busy: [429, "Too Many Requests", "Too many heavy reports of the project at once: try again"],
};

const CODES: Partial<Record<ReportFailure, string>> = {
  too_heavy: "report_too_heavy",
  busy: "report_busy",
  not_configured: "report_not_configured",
};

function sendFailure(
  reply: FastifyReply,
  failure: { reason: ReportFailure; message?: string | undefined; missing?: string[] | undefined },
) {
  const [status, error, standard] = MESSAGES[failure.reason];
  const code = CODES[failure.reason];
  return reply.code(status).send({
    statusCode: status,
    error,
    message: failure.message ?? standard,
    ...(code === undefined ? {} : { code }),
    ...(failure.missing === undefined ? {} : { missing_params: failure.missing }),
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
    hidden: c.hidden === true,
  })),
  rows: r.rows,
  labels: r.labels,
  truncated: r.truncated,
  next_cursor: r.nextCursor,
});

const entryBody = (e: ReportEntry) => ({
  id: e.id,
  template_key: e.templateKey,
  title: e.title,
  visible_to_client: e.visibleToClient,
  missing_params: e.missing,
  views: e.views as Record<string, unknown>[],
});

const settingsBody = (s: ReportSettings): z.infer<typeof ReportSettingsBody> => ({
  ...(Object.fromEntries(
    REPORT_TEMPLATE_PARAMS.map((p) => [
      p,
      { key: s[p].key, label: s[p].label, candidates: s[p].candidates },
    ]),
  ) as Omit<z.infer<typeof ReportSettingsBody>, "hide_staff_names">),
  hide_staff_names: s.hideStaffNames,
});

const screenOf = (b: z.infer<typeof ReportRun> | z.infer<typeof ReportDefinitionRun>) => ({
  period: b.period as ReportRange | undefined,
  date: b.date,
  filters: b.filters as ReportFilter | undefined,
});

const RIGHTS =
  "Platform admin and the Project admin — the whole project; a supervisor — their subtree, whatever the filters; the observer — the whole project, reports for the client only, without task and sync fields and, if the project hides staff names, without staff and supervisor fields (ADR-0074).";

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
        if (!result.ok) return sendFailure(reply, result);
        return fieldsBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/reports",
      {
        preHandler: signedIn,
        schema: {
          summary: "Reports of the project: the 8 standard ones by their order",
          description: `Standard reports appear in a project at its first list and follow the templates of the repository and the questions chosen in the settings «Reports» (ADR-0066). ${RIGHTS}`,
          params: ProjectParams,
          response: {
            200: z.array(ReportListEntry),
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.listReports(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return result.value.map(entryBody);
      },
    );

    const settingsResponse = {
      200: ReportSettingsBody,
      401: ErrorResponse,
      403: ErrorResponse,
      404: ErrorResponse,
    };
    const SETTINGS_RIGHTS =
      "Platform admin and the Project admin; anyone else who sees the project — 403.";

    app.get(
      "/projects/:projectId/report-settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "The settings «Reports»: questions of availability, price, promo and the RRP",
          description: `A parameter never chosen gets the single fitting question automatically (not the RRP). ${SETTINGS_RIGHTS}`,
          params: ProjectParams,
          response: settingsResponse,
        },
      },
      async (request, reply) => {
        const result = await service.reportSettings(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result);
        return settingsBody(result.value);
      },
    );

    app.patch(
      "/projects/:projectId/report-settings",
      {
        preHandler: signedIn,
        schema: {
          summary: "Choose questions of standard reports; a field left out keeps its value",
          description: `\`null\` clears a choice, and it is not made automatically again. A key that does not fit the parameter — 400 with the field. ${SETTINGS_RIGHTS}`,
          params: ProjectParams,
          body: UpdateReportSettingsRequest,
          response: { ...settingsResponse, 400: ErrorResponse },
        },
      },
      async (request, reply) => {
        const result = await service.reportSettings(
          currentUser(request),
          request.params.projectId,
          (({ hide_staff_names, ...params }) => ({ ...params, hideStaffNames: hide_staff_names }))(
            request.body,
          ),
        );
        if (!result.ok) return sendFailure(reply, result);
        return settingsBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/home",
      {
        preHandler: signedIn,
        schema: {
          summary: "Home page of the project: tiles, charts and «Needs attention»",
          description: `Tiles of the current month up to today against the same days of the previous one; every number is a view of a standard report run by the compiler, so the report opened with the same period shows it (ADR-0073). A tile or chart refused by the limits has state \`unavailable\`. ${RIGHTS}`,
          params: ProjectParams,
          response: {
            200: ProjectHomeBody,
            401: ErrorResponse,
            403: ErrorResponse,
            404: ErrorResponse,
          },
        },
      },
      async (request, reply) => {
        const result = await service.home(
          currentUser(request),
          request.params.projectId,
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result);
        return homeBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/reports/:reportId/run",
      {
        preHandler: signedIn,
        schema: {
          summary: "Run one view of a report of the project with the filters of the screen",
          description: `A refused definition or filter — 400 with the path; a standard report whose question is not chosen — 409 report_not_configured with missing_params; over 15 s — 422 report_too_heavy; no place for a heavy query within 15 s — 429 report_busy. «Answers» comes in pages of 500 rows (\`cursor\` ← \`next_cursor\`) over at most 93 days, a longer period — 400 (ADR-0087). ${RIGHTS}`,
          params: ReportParams,
          body: ReportRun,
          response: { 200: ReportResultBody, ...refusals, 409: ReportRefusal },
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
          request.body.cursor,
        );
        if (!result.ok) return sendFailure(reply, result);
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
          request.body.cursor,
        );
        if (!result.ok) return sendFailure(reply, result);
        return resultBody(result.value);
      },
    );
  };
}
