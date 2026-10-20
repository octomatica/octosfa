// The visit plan of a project in the admin (task 3.2, ADR-0039): rules, their file, the plan of a
// day. Results are plain values; routes.ts turns them into HTTP responses.
import type { AppDatabase, Transaction } from "@sfa/db";
import { lockChangeSeq } from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import {
  FileError,
  type FileFormat,
  type PlanOutlet,
  type PlanOutlets,
  readTable,
} from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  ProjectLookup,
  ProjectMember,
} from "../projects/index.ts";
import type { PlanLinks } from "../visits/index.ts";
import { addDays, expand, isCalendarDate, localDate } from "./expand.ts";
import { type ExpansionResult, expandPlan } from "./expansion.ts";
import {
  type Pair,
  type PlanRow,
  planRepository,
  type RuleFilter,
  type StoredRule,
} from "./repository.ts";
import { type PlanRowError, type RuleFields, type RuleRow, ruleRows } from "./rule-rows.ts";

/** Who manages the plan: Platform admin and the Project admin of the project. */
export const PLAN_EDITOR_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** Name shown for a person who is no longer a field worker of the project. */
export const FORMER_FIELD_WORKER = "Former field worker";

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; reason: "not_found" | "forbidden" | "rule_not_found" }
  /** A field of the rule is refused; `message` starts with its path (`body/…`). */
  | { ok: false; reason: "invalid_rule"; message: string }
  /** The file cannot be read at all. */
  | { ok: false; reason: "invalid_file"; message: string };

/** A rule as the admin shows it. */
export interface RuleView extends Omit<StoredRule, "userId" | "outletId"> {
  user: ProjectMember;
  outlet: Pick<PlanOutlet, "id" | "externalCode" | "name">;
  /** The template is set but the current version does not have it (Г2). */
  templateMissing: boolean;
}

/** A planned visit of a day as the admin shows it. */
export interface PlanItem {
  /** `null` — a preview computed from the rules (ADR-0039 п. 7). */
  id: string | null;
  ruleId: string;
  user: ProjectMember;
  outlet: Pick<PlanOutlet, "id" | "externalCode" | "name" | "address" | "city">;
  templateKey: string | null;
  templateMissing: boolean;
  position: number | null;
}

export interface ImportSummary {
  created: number;
  deactivated: number;
  unchanged: number;
  errors: PlanRowError[];
}

/** Fields of the admin form; `undefined` in a change — keep. */
export interface RuleInput {
  userId?: string | undefined;
  outletId?: string | undefined;
  weekdays?: number[] | null | undefined;
  cycleWeeks?: number | undefined;
  validFrom?: string | null | undefined;
  validTo?: string | null | undefined;
  templateKey?: string | null | undefined;
  position?: number | null | undefined;
  active?: boolean | undefined;
}

export interface PlanServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  people: Pick<ProjectLookup, "get" | "fieldWorkers" | "fieldWorkerAccounts">;
  outlets: PlanOutlets;
  configs: Pick<ConfigDocuments, "currentTemplateKeys">;
  links: PlanLinks;
  now: () => Date;
}

interface ProjectCtx {
  tenantId: string;
  projectId: string;
  userId: string;
  timezone: string;
}

const fail = <R extends Exclude<Result<never>, { ok: true }>>(r: R) => r;

/** Whether a stored rule says the same as a row of a file (ADR-0039 п. 2). */
function sameRule(stored: StoredRule, row: RuleFields): boolean {
  const days = (d: readonly number[] | null) => (d === null ? "" : d.join(","));
  return (
    days(stored.weekdays) === days(row.weekdays) &&
    stored.cycleWeeks === row.cycleWeeks &&
    (row.validFrom === null || stored.validFrom === row.validFrom) &&
    stored.validTo === row.validTo &&
    stored.templateKey === row.templateKey &&
    stored.position === row.position
  );
}

/** What makes two rows of one pair the same rule. */
const ruleIdentity = (r: RuleFields) =>
  JSON.stringify([r.weekdays, r.cycleWeeks, r.validFrom, r.validTo, r.templateKey, r.position]);

const pairKey = (p: Pair) => `${p.userId}|${p.outletId}`;

export class PlanService {
  private readonly deps: PlanServiceDeps;

  constructor(deps: PlanServiceDeps) {
    this.deps = deps;
  }

  private async project(user: CurrentUser, projectId: string): Promise<Result<ProjectCtx>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail({ ok: false, reason: "not_found" });
    if (!PLAN_EDITOR_ROLES.includes(scope.role)) return fail({ ok: false, reason: "forbidden" });
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    const project = await this.deps.people.get(ctx, projectId);
    if (!project) return fail({ ok: false, reason: "not_found" });
    return { ok: true, value: { ...ctx, timezone: project.timezone } };
  }

  private expand(
    tx: Transaction,
    ctx: ProjectCtx,
    pairs?: readonly Pair[],
  ): Promise<ExpansionResult> {
    return expandPlan(tx, this.deps, {
      tenantId: ctx.tenantId,
      projectId: ctx.projectId,
      timezone: ctx.timezone,
      now: this.deps.now(),
      pairs,
    });
  }

  /** The daily expansion of one project (ADR-0039 п. 6): every rule, every outlet. */
  expandProject(project: {
    tenantId: string;
    id: string;
    timezone: string;
  }): Promise<ExpansionResult> {
    const ctx = {
      tenantId: project.tenantId,
      projectId: project.id,
      userId: "",
      timezone: project.timezone,
    };
    return this.deps.appDb.withContext(
      { tenantId: project.tenantId, projectId: project.id },
      async (tx) => {
        await lockChangeSeq(tx, project.id);
        return this.expand(tx, ctx);
      },
    );
  }

  async listRules(
    user: CurrentUser,
    projectId: string,
    filter: RuleFilter,
  ): Promise<Result<{ total: number; rules: RuleView[] }>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const ctx = project.value;
    const workers = await this.deps.people.fieldWorkers(ctx, projectId);
    return this.deps.appDb.withContext(ctx, async (tx) => {
      const page = await planRepository.listRules(tx, filter);
      return {
        ok: true,
        value: { total: page.total, rules: await this.views(tx, ctx, page.rules, workers) },
      };
    });
  }

  private async views(
    tx: Transaction,
    ctx: ProjectCtx,
    rules: readonly StoredRule[],
    workers: readonly ProjectMember[],
  ): Promise<RuleView[]> {
    const names = new Map(workers.map((w) => [w.id, w.name]));
    const outlets = await this.deps.outlets.byId(
      tx,
      rules.map((r) => r.outletId),
    );
    const templates = new Set(
      (await this.deps.configs.currentTemplateKeys(tx, ctx.projectId)) ?? [],
    );
    return rules.map(({ userId, outletId, ...rule }) => {
      const outlet = outlets.get(outletId);
      return {
        ...rule,
        user: { id: userId, name: names.get(userId) ?? FORMER_FIELD_WORKER },
        outlet: {
          id: outletId,
          externalCode: outlet?.externalCode ?? "",
          name: outlet?.name ?? "",
        },
        templateMissing: rule.templateKey !== null && !templates.has(rule.templateKey),
      };
    });
  }

  /** A new rule from the admin form: it assigns the outlet and changes the plan at once. */
  createRule(user: CurrentUser, projectId: string, input: RuleInput): Promise<Result<RuleView>> {
    return this.saveRule(user, projectId, undefined, input);
  }

  /** Changes a rule; `active: false` deactivates it (never deleted, ADR-0036 п. 3). */
  updateRule(
    user: CurrentUser,
    projectId: string,
    ruleId: string,
    input: RuleInput,
  ): Promise<Result<RuleView>> {
    return this.saveRule(user, projectId, ruleId, input);
  }

  private async saveRule(
    user: CurrentUser,
    projectId: string,
    ruleId: string | undefined,
    input: RuleInput,
  ): Promise<Result<RuleView>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const ctx = project.value;
    const workers = await this.deps.people.fieldWorkers(ctx, projectId);
    return this.deps.appDb.withContext(ctx, async (tx): Promise<Result<RuleView>> => {
      // ADR-0019 п. 1: first, before reading anything the decision depends on.
      await lockChangeSeq(tx, projectId);
      const stored = ruleId === undefined ? undefined : await planRepository.rule(tx, ruleId);
      if (ruleId !== undefined && !stored) return fail({ ok: false, reason: "rule_not_found" });

      const userId = stored?.userId ?? input.userId ?? "";
      const outletId = stored?.outletId ?? input.outletId ?? "";
      const active = input.active ?? stored?.active ?? true;
      let weekdays = input.weekdays !== undefined ? input.weekdays : (stored?.weekdays ?? null);
      if (weekdays !== null) weekdays = [...new Set(weekdays)].sort((a, b) => a - b);
      const fields: RuleFields = {
        weekdays: weekdays === null ? null : [...weekdays],
        cycleWeeks: input.cycleWeeks ?? stored?.cycleWeeks ?? 1,
        validFrom: input.validFrom !== undefined ? input.validFrom : (stored?.validFrom ?? null),
        // A one-off visit turned into a repeating one does not keep its date as the end.
        validTo:
          input.validTo !== undefined
            ? input.validTo
            : stored?.weekdays === null && weekdays !== null
              ? null
              : (stored?.validTo ?? null),
        templateKey:
          input.templateKey !== undefined
            ? input.templateKey || null
            : (stored?.templateKey ?? null),
        position: input.position !== undefined ? input.position : (stored?.position ?? null),
      };
      if (weekdays !== null && weekdays.length === 0) {
        return invalid("body/weekdays Choose at least one day, or none for a one-off visit");
      }
      for (const field of ["validFrom", "validTo"] as const) {
        const value = fields[field];
        if (value !== null && !isCalendarDate(value)) {
          return invalid(
            `body/${field === "validFrom" ? "valid_from" : "valid_to"} Not a date, YYYY-MM-DD`,
          );
        }
      }
      if (weekdays === null) {
        if (fields.validFrom === null)
          return invalid("body/valid_from A one-off visit needs its date");
        fields.validTo = fields.validFrom;
      }
      const validFrom = fields.validFrom ?? localDate(ctx.timezone, this.deps.now());
      if (fields.validTo !== null && fields.validTo < validFrom) {
        return invalid("body/valid_to Before valid_from");
      }

      // A deactivation needs no checks: the people and outlets of an old rule may be gone.
      if (active) {
        if (!workers.some((w) => w.id === userId)) {
          return invalid("body/user_id Not a field worker of this project");
        }
        const outlet = (await this.deps.outlets.byId(tx, [outletId])).get(outletId);
        if (!outlet) return invalid("body/outlet_id Not an outlet of this project");
        if (!outlet.active) return invalid("body/outlet_id The outlet is deactivated");
        const templateChanged = !stored?.active || fields.templateKey !== stored.templateKey;
        if (fields.templateKey !== null && templateChanged) {
          const keys = await this.deps.configs.currentTemplateKeys(tx, projectId);
          if (!keys?.includes(fields.templateKey)) {
            return invalid("body/template_key No such template in the current visit config");
          }
        }
      }

      let id: string;
      if (!stored) {
        [id = ""] = await planRepository.insertRules(tx, ctx, [
          { userId, outletId, ...fields, validFrom },
        ]);
      } else {
        id = stored.id;
        await planRepository.updateRule(tx, id, { ...fields, validFrom, active });
      }
      if (active) await this.deps.outlets.assign(tx, ctx, [{ userId, outletId }]);
      await this.expand(tx, ctx, [{ userId, outletId }]);
      const saved = await planRepository.rule(tx, id);
      if (!saved) throw new Error("The rule was not saved");
      const [view] = await this.views(tx, ctx, [saved], workers);
      if (!view) throw new Error("The rule has no view");
      return { ok: true, value: view };
    });
  }

  async importRules(
    user: CurrentUser,
    projectId: string,
    file: { format: FileFormat; content: Buffer },
  ): Promise<Result<ImportSummary>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const ctx = project.value;

    let parsed: ReturnType<typeof ruleRows>;
    try {
      parsed = ruleRows(await readTable(file.format, file.content));
    } catch (err) {
      if (err instanceof FileError)
        return fail({ ok: false, reason: "invalid_file", message: err.message });
      throw err;
    }
    const errors = [...parsed.errors];
    const accounts = await this.deps.people.fieldWorkerAccounts(ctx, projectId);
    const byEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a.id]));

    const summary = await this.deps.appDb.withContext(ctx, async (tx) => {
      await lockChangeSeq(tx, projectId);
      const outlets = await this.deps.outlets.byCode(tx, [
        ...parsed.rules.map((r) => r.outletCode),
        ...parsed.failed.map((r) => r.outletCode),
      ]);
      const templates = new Set((await this.deps.configs.currentTemplateKeys(tx, projectId)) ?? []);
      const today = localDate(ctx.timezone, this.deps.now());

      // A pair with a row in error keeps its rules: its rows in the file are not its whole set,
      // and the rules of the rows in error would otherwise be deactivated (ADR-0039 п. 2). Its
      // good rows are still added (S3-P1).
      const held = new Set<string>();
      const hold = (email: string, outletCode: string) => {
        const userId = byEmail.get(email.toLowerCase());
        const outletId = outlets.get(outletCode)?.id;
        if (userId && outletId) held.add(pairKey({ userId, outletId }));
      };
      for (const row of parsed.failed) hold(row.email, row.outletCode);

      // Rows that passed every check, by pair: the whole set of the pair's active rules.
      const pairs = new Map<string, { pair: Pair; rows: RuleRow[] }>();
      for (const row of parsed.rules) {
        const rowError = (column: string, code: PlanRowError["code"], message: string) => {
          errors.push({ row: row.row, column, code, message });
          hold(row.email, row.outletCode);
        };
        const userId = byEmail.get(row.email.toLowerCase());
        const outlet = outlets.get(row.outletCode);
        if (!userId) {
          rowError("user_email", "not_field_worker", "Not a field worker of this project");
          continue;
        }
        if (!outlet) {
          rowError("outlet_code", "unknown_outlet", "No outlet with this code in the project");
          continue;
        }
        if (row.active && !outlet.active) {
          rowError("outlet_code", "inactive_outlet", "The outlet is deactivated");
          continue;
        }
        if (row.active && row.templateKey !== null && !templates.has(row.templateKey)) {
          rowError(
            "template_key",
            "unknown_template",
            "No such template in the current visit config",
          );
          continue;
        }
        if (row.validTo !== null && row.validFrom === null && row.validTo < today) {
          rowError("valid_to", "invalid_date", "valid_to is before today, the start of the rule");
          continue;
        }
        const pair = { userId, outletId: outlet.id };
        const entry = pairs.get(pairKey(pair)) ?? { pair, rows: [] };
        entry.rows.push(row);
        pairs.set(pairKey(pair), entry);
      }

      const stored = await planRepository.activeRules(
        tx,
        [...pairs.values()].map((e) => e.pair),
      );
      const storedByPair = new Map<string, StoredRule[]>();
      for (const rule of stored) {
        const list = storedByPair.get(pairKey(rule)) ?? [];
        list.push(rule);
        storedByPair.set(pairKey(rule), list);
      }

      const inserts: (Pair & RuleFields & { validFrom: string })[] = [];
      const deactivate: string[] = [];
      const touched: Pair[] = [];
      const assign: Pair[] = [];
      let unchanged = 0;
      for (const [k, { pair, rows }] of pairs) {
        const left = [...(storedByPair.get(k) ?? [])];
        let changed = false;
        // The same rule twice in the file is one rule.
        const distinct = new Map(
          rows.filter((r) => r.active).map((r) => [ruleIdentity(r), r] as const),
        );
        for (const row of distinct.values()) {
          const match = left.findIndex((rule) => sameRule(rule, row));
          if (match >= 0) {
            left.splice(match, 1);
            unchanged++;
          } else {
            inserts.push({ ...pair, ...row, validFrom: row.validFrom ?? today });
            changed = true;
          }
        }
        if (left.length > 0 && !held.has(k)) {
          deactivate.push(...left.map((r) => r.id));
          changed = true;
        }
        if (rows.some((r) => r.active)) assign.push(pair);
        if (changed) touched.push(pair);
      }
      await planRepository.deactivateRules(tx, deactivate);
      await planRepository.insertRules(tx, ctx, inserts);
      await this.deps.outlets.assign(tx, ctx, assign);
      await this.expand(tx, ctx, touched);
      return { created: inserts.length, deactivated: deactivate.length, unchanged };
    });
    errors.sort((a, b) => a.row - b.row);
    return { ok: true, value: { ...summary, errors } };
  }

  /**
   * The plan of a day: stored planned visits up to the project's today + 7, a preview computed from
   * the active rules after that (ADR-0039 п. 7).
   */
  async planOn(
    user: CurrentUser,
    projectId: string,
    date: string,
    userId: string | undefined,
  ): Promise<Result<{ preview: boolean; items: PlanItem[] }>> {
    const project = await this.project(user, projectId);
    if (!project.ok) return project;
    const ctx = project.value;
    const workers = await this.deps.people.fieldWorkers(ctx, projectId);
    const names = new Map(workers.map((w) => [w.id, w.name]));
    const preview = date > addDays(localDate(ctx.timezone, this.deps.now()), 7);
    return this.deps.appDb.withContext(ctx, async (tx) => {
      let rows: Omit<PlanRow, "active">[];
      if (!preview) rows = await planRepository.planOn(tx, date, userId);
      else {
        const rules = (await planRepository.activeRules(tx)).filter(
          (r) => !userId || r.userId === userId,
        );
        const active = await this.deps.outlets.byId(
          tx,
          rules.map((r) => r.outletId),
        );
        rows = expand(rules, (outletId) =>
          active.get(outletId)?.active ? { from: date, to: date } : undefined,
        ).map((v) => ({ ...v, id: "" }));
      }
      const outlets = await this.deps.outlets.byId(
        tx,
        rows.map((r) => r.outletId),
      );
      const templates = new Set((await this.deps.configs.currentTemplateKeys(tx, projectId)) ?? []);
      const items: PlanItem[] = rows.map((r) => {
        const o = outlets.get(r.outletId);
        return {
          id: r.id === "" ? null : r.id,
          ruleId: r.ruleId,
          user: { id: r.userId, name: names.get(r.userId) ?? FORMER_FIELD_WORKER },
          outlet: {
            id: r.outletId,
            externalCode: o?.externalCode ?? "",
            name: o?.name ?? "",
            address: o?.address ?? null,
            city: o?.city ?? null,
          },
          templateKey: r.templateKey,
          templateMissing: r.templateKey !== null && !templates.has(r.templateKey),
          position: r.position,
        };
      });
      items.sort(
        (a, b) =>
          a.user.name.localeCompare(b.user.name) ||
          a.user.id.localeCompare(b.user.id) ||
          (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) ||
          a.outlet.externalCode.localeCompare(b.outlet.externalCode),
      );
      return { ok: true, value: { preview, items } };
    });
  }
}

function invalid(message: string): Result<never> {
  return { ok: false, reason: "invalid_rule", message };
}
