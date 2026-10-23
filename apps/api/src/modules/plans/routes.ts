// HTTP of `plans` under the admin prefix (`/api/admin/v1`): rules of the visit plan, their file
// and the plan of a day (task 3.2, ADR-0039 п. 7).
import type { FastifyReply } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { type Messages, messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { decodeFile, importFile, MAX_BASE64 } from "../catalog/index.ts";
import { PLAN_ROW_ERROR_CODES, PLAN_RULE_COLUMNS } from "./rule-rows.ts";
import type { PlanItem, PlanService, Result, RuleView } from "./service.ts";

const STATUS = (m: Messages) =>
  ({
    not_found: [404, "Not Found", m.common.notFound],
    rule_not_found: [404, "Not Found", m.common.notFound],
    forbidden: [403, "Forbidden", m.plans.forbidden],
  }) as const;

function sendFailure(reply: FastifyReply, result: Exclude<Result<unknown>, { ok: true }>) {
  if (result.reason === "invalid_rule" || result.reason === "invalid_file") {
    return reply.code(400).send({ statusCode: 400, error: "Bad Request", message: result.message });
  }
  const [status, error, message] = STATUS(messages())[result.reason];
  return reply.code(status).send({ statusCode: status, error, message });
}

const ProjectParams = z.object({ projectId: z.uuid() });
const RuleParams = z.object({ projectId: z.uuid(), ruleId: z.uuid() });

const date = z.iso.date();
const weekdays = z.array(z.number().int().min(1).max(7)).max(7);

const Person = z.object({ id: z.uuid(), name: z.string() }).meta({ id: "PlanPerson" });

const PlanRule = z
  .object({
    id: z.uuid(),
    user: Person,
    outlet: z.object({ id: z.uuid(), external_code: z.string(), name: z.string() }),
    /** ISO days ascending, 1 = Monday; `null` — a one-off visit on `valid_from`. */
    weekdays: weekdays.nullable(),
    cycle_weeks: z.number().int(),
    valid_from: date,
    valid_to: date.nullable(),
    template_key: z.string().nullable(),
    /** The template is set but the current visit config does not have it: «No visit form». */
    template_missing: z.boolean(),
    position: z.number().int().nullable(),
    active: z.boolean(),
    created_at: z.iso.datetime(),
  })
  .meta({ id: "PlanRule" });

const PlanRulePage = z
  .object({ total: z.number().int(), rules: z.array(PlanRule) })
  .meta({ id: "PlanRulePage" });

const RuleQuery = z.object({
  user_id: z.uuid().optional(),
  outlet_id: z.uuid().optional(),
  /** Absent — active and deactivated. */
  active: z.enum(["true", "false"]).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

const ruleFields = {
  weekdays: weekdays.nullable().optional(),
  cycle_weeks: z.number().int().min(1).max(52).optional(),
  valid_from: date.nullable().optional(),
  valid_to: date.nullable().optional(),
  template_key: z.string().max(200).nullable().optional(),
  position: z.number().int().min(0).max(1_000_000).nullable().optional(),
};

const CreatePlanRuleRequest = z
  .strictObject({
    user_id: z.uuid(),
    outlet_id: z.uuid(),
    ...ruleFields,
    weekdays: weekdays.nullable(),
  })
  .meta({
    id: "CreatePlanRuleRequest",
    description:
      "weekdays null — a one-off visit on valid_from (required then). valid_from left out — today of the project. The rule assigns the outlet to the field worker.",
  });

const UpdatePlanRuleRequest = z
  .strictObject({ ...ruleFields, active: z.boolean().optional() })
  .meta({
    id: "UpdatePlanRuleRequest",
    description:
      "A field left out keeps its value. active: false deactivates the rule; true returns it.",
  });

const ImportPlanRulesRequest = z.object(importFile).meta({
  id: "ImportPlanRulesRequest",
  description: `Known columns (the header row; case and spaces ignored): ${PLAN_RULE_COLUMNS.join(", ")}. user_email and outlet_code are required, and one of weekdays or date per row. Rows of one field worker and outlet replace the active rules of that pair; a pair with a row in error keeps its rules, and its good rows are added. Other columns are ignored.`,
});

const PlanImportRowError = z
  .object({
    row: z.number().int(),
    column: z.string().optional(),
    code: z.enum(PLAN_ROW_ERROR_CODES),
    message: z.string(),
  })
  .meta({ id: "PlanImportRowError" });

const ImportPlanRulesResult = z
  .object({
    created: z.number().int(),
    /** Active rules of the pairs in the file that the file no longer has. */
    deactivated: z.number().int(),
    /** Rows matching an active rule exactly: not written. */
    unchanged: z.number().int(),
    errors: z.array(PlanImportRowError),
  })
  .meta({ id: "ImportPlanRulesResult" });

const PlanQuery = z.object({ date, user_id: z.uuid().optional() });

const PlanDay = z
  .object({
    date,
    /** The day is past today + 7: computed from the rules, not stored yet. */
    preview: z.boolean(),
    visits: z.array(
      z.object({
        /** `null` in a preview. */
        id: z.uuid().nullable(),
        rule_id: z.uuid(),
        user: Person,
        outlet: z.object({
          id: z.uuid(),
          external_code: z.string(),
          name: z.string(),
          address: z.string().nullable(),
          city: z.string().nullable(),
        }),
        template_key: z.string().nullable(),
        template_missing: z.boolean(),
        position: z.number().int().nullable(),
      }),
    ),
  })
  .meta({ id: "PlanDay" });

const ruleBody = (r: RuleView) => ({
  id: r.id,
  user: r.user,
  outlet: { id: r.outlet.id, external_code: r.outlet.externalCode, name: r.outlet.name },
  weekdays: r.weekdays === null ? null : [...r.weekdays],
  cycle_weeks: r.cycleWeeks,
  valid_from: r.validFrom,
  valid_to: r.validTo,
  template_key: r.templateKey,
  template_missing: r.templateMissing,
  position: r.position,
  active: r.active,
  created_at: r.createdAt.toISOString(),
});

const itemBody = (i: PlanItem) => ({
  id: i.id,
  rule_id: i.ruleId,
  user: i.user,
  outlet: {
    id: i.outlet.id,
    external_code: i.outlet.externalCode,
    name: i.outlet.name,
    address: i.outlet.address,
    city: i.outlet.city,
  },
  template_key: i.templateKey,
  template_missing: i.templateMissing,
  position: i.position,
});

const ruleInput = (
  body: z.infer<typeof UpdatePlanRuleRequest> & { user_id?: string; outlet_id?: string },
) => ({
  userId: body.user_id,
  outletId: body.outlet_id,
  weekdays: body.weekdays,
  cycleWeeks: body.cycle_weeks,
  validFrom: body.valid_from,
  validTo: body.valid_to,
  templateKey: body.template_key,
  position: body.position,
  active: body.active,
});

export function adminRoutes(service: PlanService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");
    const denied = { 401: ErrorResponse, 403: ErrorResponse, 404: ErrorResponse };

    app.get(
      "/projects/:projectId/plan-rules",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Rules of the visit plan, active first, newest first (Platform admin, Project admin)",
          params: ProjectParams,
          querystring: RuleQuery,
          response: { 200: PlanRulePage, ...denied },
        },
      },
      async (request, reply) => {
        const { user_id, outlet_id, active, offset, limit } = request.query;
        const result = await service.listRules(currentUser(request), request.params.projectId, {
          userId: user_id,
          outletId: outlet_id,
          active: active === undefined ? undefined : active === "true",
          offset,
          limit,
        });
        if (!result.ok) return sendFailure(reply, result);
        return { total: result.value.total, rules: result.value.rules.map(ruleBody) };
      },
    );

    app.post(
      "/projects/:projectId/plan-rules",
      {
        preHandler: signedIn,
        schema: {
          summary: "Create a rule of the visit plan: assigns the outlet and expands the plan",
          params: ProjectParams,
          body: CreatePlanRuleRequest,
          response: { 201: PlanRule, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const result = await service.createRule(
          currentUser(request),
          request.params.projectId,
          ruleInput(request.body),
        );
        if (!result.ok) return sendFailure(reply, result);
        return reply.code(201).send(ruleBody(result.value));
      },
    );

    app.patch(
      "/projects/:projectId/plan-rules/:ruleId",
      {
        preHandler: signedIn,
        schema: {
          summary: "Change, deactivate or return a rule of the visit plan; the future plan follows",
          params: RuleParams,
          body: UpdatePlanRuleRequest,
          response: { 200: PlanRule, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const { projectId, ruleId } = request.params;
        const result = await service.updateRule(
          currentUser(request),
          projectId,
          ruleId,
          ruleInput(request.body),
        );
        if (!result.ok) return sendFailure(reply, result);
        return ruleBody(result.value);
      },
    );

    app.post(
      "/projects/:projectId/plan-rules/import",
      {
        preHandler: signedIn,
        bodyLimit: MAX_BASE64 + 1024,
        schema: {
          summary: "Import rules of the visit plan from CSV or XLSX (ADR-0039)",
          params: ProjectParams,
          body: ImportPlanRulesRequest,
          response: { 200: ImportPlanRulesResult, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const { format, content_base64 } = request.body;
        const content = decodeFile(content_base64);
        if (!content.ok) {
          return sendFailure(reply, {
            ok: false,
            reason: "invalid_file",
            message: content.reason === "invalid_file" ? content.message : messages().file.notAFile,
          });
        }
        const result = await service.importRules(currentUser(request), request.params.projectId, {
          format,
          content: content.value,
        });
        if (!result.ok) return sendFailure(reply, result);
        return result.value;
      },
    );

    app.get(
      "/projects/:projectId/plan",
      {
        preHandler: signedIn,
        schema: {
          summary:
            "Planned visits of a day by field worker and order; after today + 7 — a preview from the rules",
          params: ProjectParams,
          querystring: PlanQuery,
          response: { 200: PlanDay, 400: ErrorResponse, ...denied },
        },
      },
      async (request, reply) => {
        const { date: day, user_id } = request.query;
        const result = await service.planOn(
          currentUser(request),
          request.params.projectId,
          day,
          user_id,
        );
        if (!result.ok) return sendFailure(reply, result);
        return {
          date: day,
          preview: result.value.preview,
          visits: result.value.items.map(itemBody),
        };
      },
    );
  };
}
