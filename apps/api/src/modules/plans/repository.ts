// Tables `visit_plan_rule` and `visit_plan` of one project (task 3.2, ADR-0036, ADR-0039), inside a
// transaction of the sfa_app pool with the tenant and project context: RLS hides other projects.
import {
  and,
  desc,
  eq,
  gte,
  inArray,
  type SQL,
  sql,
  type Transaction,
  visitPlan,
  visitPlanRule,
} from "@sfa/db";
import type { ExpandableRule, PlannedVisit } from "./expand.ts";
import type { RuleFields } from "./rule-rows.ts";

export interface StoredRule extends ExpandableRule {
  active: boolean;
}

/** A stored planned visit. */
export interface PlanRow extends PlannedVisit {
  id: string;
  active: boolean;
}

export interface RuleFilter {
  userId?: string | undefined;
  outletId?: string | undefined;
  /** `undefined` — active and deactivated. */
  active?: boolean | undefined;
  offset: number;
  limit: number;
}

/** A pair «user × outlet»: the scope of a rule change and the key of a re-import. */
export interface Pair {
  userId: string;
  outletId: string;
}

const CHUNK = 500;

const ruleColumns = {
  id: visitPlanRule.id,
  userId: visitPlanRule.userId,
  outletId: visitPlanRule.outletId,
  weekdays: visitPlanRule.weekdays,
  cycleWeeks: visitPlanRule.cycleWeeks,
  validFrom: visitPlanRule.validFrom,
  validTo: visitPlanRule.validTo,
  templateKey: visitPlanRule.templateKey,
  position: visitPlanRule.position,
  active: visitPlanRule.active,
  createdAt: visitPlanRule.createdAt,
};

const planColumns = {
  id: visitPlan.id,
  userId: visitPlan.userId,
  outletId: visitPlan.outletId,
  date: visitPlan.planDate,
  ruleId: visitPlan.ruleId,
  templateKey: visitPlan.templateKey,
  position: visitPlan.position,
  active: visitPlan.active,
};

const uuids = (values: readonly string[]) => `{${values.join(",")}}`;
const nullable = (values: readonly (string | number | null)[]) =>
  `{${values.map((v) => (v === null ? "NULL" : `"${String(v).replace(/(["\\])/g, "\\$1")}"`)).join(",")}}`;

/** `(user_id, outlet_id) IN pairs` for a table with these two columns. */
function inPairs(
  columns:
    | { userId: typeof visitPlan.userId; outletId: typeof visitPlan.outletId }
    | {
        userId: typeof visitPlanRule.userId;
        outletId: typeof visitPlanRule.outletId;
      },
  pairs: readonly Pair[],
): SQL {
  return sql`(${columns.userId}, ${columns.outletId}) IN (SELECT * FROM unnest(
    ${uuids(pairs.map((p) => p.userId))}::uuid[], ${uuids(pairs.map((p) => p.outletId))}::uuid[]))`;
}

export const planRepository = {
  async listRules(
    tx: Transaction,
    filter: RuleFilter,
  ): Promise<{ total: number; rules: StoredRule[] }> {
    const conditions: SQL[] = [];
    if (filter.userId) conditions.push(eq(visitPlanRule.userId, filter.userId));
    if (filter.outletId) conditions.push(eq(visitPlanRule.outletId, filter.outletId));
    if (filter.active !== undefined) conditions.push(eq(visitPlanRule.active, filter.active));
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const [count] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(visitPlanRule)
      .where(where);
    const rules = await tx
      .select(ruleColumns)
      .from(visitPlanRule)
      .where(where)
      .orderBy(desc(visitPlanRule.active), desc(visitPlanRule.createdAt), visitPlanRule.id)
      .offset(filter.offset)
      .limit(filter.limit);
    return { total: count?.total ?? 0, rules };
  },

  async rule(tx: Transaction, id: string): Promise<StoredRule | undefined> {
    const [row] = await tx.select(ruleColumns).from(visitPlanRule).where(eq(visitPlanRule.id, id));
    return row;
  },

  /** Active rules of the pairs; `undefined` — of the whole project. */
  async activeRules(tx: Transaction, pairs?: readonly Pair[]): Promise<StoredRule[]> {
    if (pairs === undefined) {
      return tx.select(ruleColumns).from(visitPlanRule).where(eq(visitPlanRule.active, true));
    }
    const rows: StoredRule[] = [];
    for (let i = 0; i < pairs.length; i += CHUNK) {
      rows.push(
        ...(await tx
          .select(ruleColumns)
          .from(visitPlanRule)
          .where(
            and(eq(visitPlanRule.active, true), inPairs(visitPlanRule, pairs.slice(i, i + CHUNK))),
          )),
      );
    }
    return rows;
  },

  async insertRules(
    tx: Transaction,
    ctx: { tenantId: string; projectId: string },
    rules: readonly (Pair & RuleFields & { validFrom: string })[],
  ): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < rules.length; i += CHUNK) {
      const rows = await tx
        .insert(visitPlanRule)
        .values(
          rules.slice(i, i + CHUNK).map((r) => ({
            tenantId: ctx.tenantId,
            projectId: ctx.projectId,
            userId: r.userId,
            outletId: r.outletId,
            weekdays: r.weekdays,
            cycleWeeks: r.cycleWeeks,
            validFrom: r.validFrom,
            validTo: r.validTo,
            templateKey: r.templateKey,
            position: r.position,
          })),
        )
        .returning({ id: visitPlanRule.id });
      ids.push(...rows.map((r) => r.id));
    }
    return ids;
  },

  async updateRule(
    tx: Transaction,
    id: string,
    values: RuleFields & { validFrom: string; active: boolean },
  ): Promise<void> {
    await tx
      .update(visitPlanRule)
      .set({ ...values, updatedAt: sql`now()` })
      .where(eq(visitPlanRule.id, id));
  },

  async deactivateRules(tx: Transaction, ids: readonly string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += CHUNK) {
      await tx
        .update(visitPlanRule)
        .set({ active: false, updatedAt: sql`now()` })
        .where(
          and(inArray(visitPlanRule.id, ids.slice(i, i + CHUNK)), eq(visitPlanRule.active, true)),
        );
    }
  },

  /**
   * Planned visits from `from` on, active or not, of the pairs; `undefined` — of the whole project.
   */
  async planRows(tx: Transaction, from: string, pairs?: readonly Pair[]): Promise<PlanRow[]> {
    if (pairs === undefined) {
      return tx.select(planColumns).from(visitPlan).where(gte(visitPlan.planDate, from));
    }
    const rows: PlanRow[] = [];
    for (let i = 0; i < pairs.length; i += CHUNK) {
      rows.push(
        ...(await tx
          .select(planColumns)
          .from(visitPlan)
          .where(
            and(gte(visitPlan.planDate, from), inPairs(visitPlan, pairs.slice(i, i + CHUNK))),
          )),
      );
    }
    return rows;
  },

  /** New planned visits; their ids in the same order. */
  async insertPlans(
    tx: Transaction,
    ctx: { tenantId: string; projectId: string },
    visits: readonly PlannedVisit[],
  ): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < visits.length; i += CHUNK) {
      const rows = await tx
        .insert(visitPlan)
        .values(
          visits.slice(i, i + CHUNK).map((v) => ({
            tenantId: ctx.tenantId,
            projectId: ctx.projectId,
            userId: v.userId,
            outletId: v.outletId,
            planDate: v.date,
            ruleId: v.ruleId,
            templateKey: v.templateKey,
            position: v.position,
          })),
        )
        .returning({ id: visitPlan.id });
      ids.push(...rows.map((r) => r.id));
    }
    return ids;
  },

  /** Planned visits by id get their new owner and become active (one statement per chunk). */
  async updatePlans(
    tx: Transaction,
    rows: readonly {
      id: string;
      ruleId: string;
      templateKey: string | null;
      position: number | null;
    }[],
  ): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      await tx.execute(sql`
        UPDATE visit_plan p
        SET rule_id = u.rule_id, template_key = u.template_key, position = u.position,
          active = true, updated_at = now()
        FROM unnest(
          ${uuids(chunk.map((r) => r.id))}::uuid[],
          ${uuids(chunk.map((r) => r.ruleId))}::uuid[],
          ${nullable(chunk.map((r) => r.templateKey))}::text[],
          ${nullable(chunk.map((r) => r.position))}::int[]
        ) AS u(id, rule_id, template_key, position)
        WHERE p.id = u.id`);
    }
  },

  async deactivatePlans(tx: Transaction, ids: readonly string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += CHUNK) {
      await tx
        .update(visitPlan)
        .set({ active: false, updatedAt: sql`now()` })
        .where(inArray(visitPlan.id, ids.slice(i, i + CHUNK)));
    }
  },

  /** Active planned visits on `date`, of one user or everyone. */
  planOn(tx: Transaction, date: string, userId?: string): Promise<PlanRow[]> {
    return tx
      .select(planColumns)
      .from(visitPlan)
      .where(
        and(
          eq(visitPlan.planDate, date),
          eq(visitPlan.active, true),
          userId ? eq(visitPlan.userId, userId) : undefined,
        ),
      );
  },

  /** The active planned visit of a user at an outlet on a date; `undefined` — none. */
  async activePlanId(
    tx: Transaction,
    day: { userId: string; outletId: string; date: string },
  ): Promise<string | undefined> {
    const [row] = await tx
      .select({ id: visitPlan.id })
      .from(visitPlan)
      .where(
        and(
          eq(visitPlan.userId, day.userId),
          eq(visitPlan.outletId, day.outletId),
          eq(visitPlan.planDate, day.date),
          eq(visitPlan.active, true),
        ),
      );
    return row?.id;
  },

  /** Active rules naming a template not among `keys`: the key and the number of rules. */
  async withoutTemplate(
    tx: Transaction,
    keys: readonly string[],
  ): Promise<{ templateKey: string; rules: number }[]> {
    const rows = await tx
      .select({ templateKey: visitPlanRule.templateKey, rules: sql<number>`count(*)::int` })
      .from(visitPlanRule)
      .where(
        and(
          eq(visitPlanRule.active, true),
          sql`${visitPlanRule.templateKey} IS NOT NULL`,
          keys.length > 0
            ? sql`${visitPlanRule.templateKey} <> ALL(${nullable(keys)}::text[])`
            : undefined,
        ),
      )
      .groupBy(visitPlanRule.templateKey)
      .orderBy(visitPlanRule.templateKey);
    return rows.map((r) => ({ templateKey: r.templateKey ?? "", rules: r.rules }));
  },
};
