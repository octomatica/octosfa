// Running reports for the admin app (task 5.4, ADR-0065 п. 7–10): who may run what, the field
// catalog with its cache, the screen's filters, the limits and the journal `reports.query`.
import { parseReportDefinition, type ReportDefinition, type ReportParseResult } from "@sfa/config";
import { type AppDatabase, and, eq, report, sql, type Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import type { CurrentUser } from "../auth/index.ts";
import type { ReportAttributes } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  OrgStructure,
  ProjectSettings,
} from "../projects/index.ts";
import type { SyncState } from "../sync/index.ts";
import { type ProjectCatalog, projectCatalog, type QuestionPart, questionPart } from "./catalog.ts";
import { type CompiledReport, CompileError, compileReport, type ReportColumn } from "./compiler.ts";
import { localDate } from "./dates.ts";
import { type ScreenFilters, withScreen } from "./screen.ts";
import { Semaphore } from "./semaphore.ts";

/**
 * Who runs reports in slice 5: Platform admin and the Project admin — the whole project, a
 * supervisor — their subtree (ADR-0065 п. 7). The observer comes with task 5.11.
 */
export const REPORT_RUNNER_ROLES: readonly AdminRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
];

export interface ReportLimits {
  /** `statement_timeout` of one view (RFC-5: 15 s). */
  timeoutMs: number;
  /** Heavy queries at once per project (RFC-5: 2). */
  heavyPerProject: number;
  /** How long a heavy query waits for a place. */
  waitMs: number;
}

export const REPORT_LIMITS: ReportLimits = {
  timeoutMs: 15_000,
  heavyPerProject: 2,
  waitMs: 15_000,
};

export interface ReportsDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  org: Pick<OrgStructure, "subtree">;
  configs: Pick<ConfigDocuments, "currentVersion" | "find">;
  attributes: ReportAttributes;
  settings: Pick<ProjectSettings, "timezone" | "cancelReasons">;
  sync: SyncState;
  now: () => Date;
  limits: ReportLimits;
}

export type ReportFailure =
  /** The project, or the report in it, is not visible to the user. */
  | "not_found"
  /** The user sees the project but not its reports (the observer before 5.11). */
  | "forbidden"
  /** The definition or the screen's filters are refused: `message` says where and why. */
  | "invalid"
  /** `statement_timeout` (RFC-5 «Отчёт слишком тяжёлый»). */
  | "too_heavy"
  /** No place for a heavy query within the wait. */
  | "busy";

export type ReportsResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: ReportFailure; message?: string | undefined };

export type Cell = string | number | boolean | null;

export interface ReportResult {
  columns: ReportColumn[];
  rows: Cell[][];
  /** Names of the users, outlets and SKU in the rows, by id. */
  labels: Record<string, string>;
  /** There are more rows than the limit of the view. */
  truncated: boolean;
}

/** What the photo report may show to a user (ADR-0067 п. 5). */
export interface PhotoScope {
  scope: AdminProjectScope;
  /** A supervisor's subtree; `undefined` — the whole project. */
  team: string[] | undefined;
  /** Question labels by key: the latest published version that has the key. */
  questions: Map<string, string>;
}

/** What a run is, for the journal: a stored report or a definition from the request. */
interface RunSubject {
  reportId?: string | undefined;
  templateKey?: string | null | undefined;
  view: number;
}

interface RunContext {
  scope: AdminProjectScope;
  timezone: string;
  team: string[] | undefined;
  catalog: ProjectCatalog;
  cancelReasons: Map<string, string>;
}

const fail = (reason: ReportFailure, message?: string) => ({ ok: false, reason, message }) as const;

const issuesMessage = (r: Extract<ReportParseResult<unknown>, { ok: false }>) =>
  r.issues.map((i) => (i.path === "" ? i.message : `${i.path}: ${i.message}`)).join("; ");

/** Postgres `query_canceled` (57014) — `statement_timeout`; drizzle wraps driver errors. */
function isTimeout(err: unknown): boolean {
  for (let e = err; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === "57014") return true;
  }
  return false;
}

export class ReportsService {
  private readonly questions = new Map<string, { version: number | null; part: QuestionPart }>();
  private readonly heavy: Semaphore;
  private readonly deps: ReportsDeps;

  constructor(deps: ReportsDeps) {
    this.deps = deps;
    this.heavy = new Semaphore(deps.limits.heavyPerProject, deps.limits.waitMs);
  }

  /** The field catalog of the project (`GET …/report-fields`). */
  async catalog(user: CurrentUser, projectId: string): Promise<ReportsResult<ProjectCatalog>> {
    const scope = await this.allowed(user, projectId);
    if (!scope.ok) return scope;
    const catalog = await this.deps.appDb.withContext(
      { tenantId: scope.value.tenantId, projectId, userId: user.id },
      (tx) => this.loadCatalog(tx, projectId),
      { accessMode: "read only" },
    );
    return { ok: true, value: catalog };
  }

  /** View `view` of the stored report `reportId` with the screen's filters. */
  async runReport(
    user: CurrentUser,
    projectId: string,
    reportId: string,
    view: number,
    screen: ScreenFilters,
    log: FastifyBaseLogger,
  ): Promise<ReportsResult<ReportResult>> {
    const allowed = await this.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const loaded = await this.deps.appDb.withContext(
      { tenantId: allowed.value.tenantId, projectId, userId: user.id },
      async (tx) => {
        const [row] = await tx
          .select({ templateKey: report.templateKey, views: report.views })
          .from(report)
          .where(and(eq(report.projectId, projectId), eq(report.id, reportId)));
        if (row === undefined) return undefined;
        return { row, ctx: await this.context(tx, user, allowed.value) };
      },
      { accessMode: "read only" },
    );
    if (loaded === undefined) return fail("not_found");
    const views = Array.isArray(loaded.row.views) ? loaded.row.views : [];
    if (view >= views.length) return fail("invalid", `body/view: the report has ${views.length}`);
    const parsed = parseReportDefinition(views[view]);
    if (!parsed.ok) return fail("invalid", `Stored report: ${issuesMessage(parsed)}`);
    const subject = { reportId, templateKey: loaded.row.templateKey, view };
    return this.run(user, loaded.ctx, parsed.value, screen, subject, log);
  }

  /** A definition from the request (templates, the builder of slice 6) with the screen's filters. */
  async runDefinition(
    user: CurrentUser,
    projectId: string,
    definition: unknown,
    screen: ScreenFilters,
    log: FastifyBaseLogger,
  ): Promise<ReportsResult<ReportResult>> {
    const allowed = await this.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const parsed = parseReportDefinition(definition);
    if (!parsed.ok) return fail("invalid", `body/definition: ${issuesMessage(parsed)}`);
    const ctx = await this.deps.appDb.withContext(
      { tenantId: allowed.value.tenantId, projectId, userId: user.id },
      (tx) => this.context(tx, user, allowed.value),
      { accessMode: "read only" },
    );
    return this.run(user, ctx, parsed.value, screen, { view: 0 }, log);
  }

  /**
   * Who sees which photos (ADR-0067 п. 5): the rights of reports, the supervisor's subtree and the
   * question labels of the catalog.
   */
  async photoScope(user: CurrentUser, projectId: string): Promise<ReportsResult<PhotoScope>> {
    const allowed = await this.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const scope = allowed.value;
    const value = await this.deps.appDb.withContext(
      { tenantId: scope.tenantId, projectId, userId: user.id },
      async (tx) => {
        const team =
          scope.role === "supervisor"
            ? await this.deps.org.subtree(tx, projectId, user.id)
            : undefined;
        const catalog = await this.loadCatalog(tx, projectId);
        const questions = new Map<string, string>();
        for (const f of catalog.fields.values()) {
          if (f.id.startsWith("q.")) questions.set(f.id.slice(2), f.label);
        }
        return { scope, team, questions };
      },
      { accessMode: "read only" },
    );
    return { ok: true, value };
  }

  private async allowed(
    user: CurrentUser,
    projectId: string,
  ): Promise<ReportsResult<AdminProjectScope>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (scope === undefined) return fail("not_found");
    if (!REPORT_RUNNER_ROLES.includes(scope.role)) return fail("forbidden");
    return { ok: true, value: scope };
  }

  private async context(
    tx: Transaction,
    user: CurrentUser,
    scope: AdminProjectScope,
  ): Promise<RunContext> {
    // One after another: the queries share the connection of the transaction.
    const timezone = (await this.deps.settings.timezone(tx, scope.projectId)) ?? "UTC";
    const team =
      scope.role === "supervisor"
        ? await this.deps.org.subtree(tx, scope.projectId, user.id)
        : undefined;
    const catalog = await this.loadCatalog(tx, scope.projectId);
    const reasons = await this.deps.settings.cancelReasons(tx, scope.projectId);
    return {
      scope,
      timezone,
      team,
      catalog,
      cancelReasons: new Map(reasons.map((r) => [r.key, r.name])),
    };
  }

  /** Questions are rebuilt only after a new publication; attributes are read every time. */
  private async loadCatalog(tx: Transaction, projectId: string): Promise<ProjectCatalog> {
    const version = await this.deps.configs.currentVersion(tx, projectId);
    let cached = this.questions.get(projectId);
    if (cached === undefined || cached.version !== version) {
      const documents: unknown[] = [];
      for (let v = 1; v <= (version ?? 0); v++) {
        const document = await this.deps.configs.find(tx, projectId, v);
        if (document !== undefined) documents.push(document);
      }
      cached = { version, part: questionPart(documents) };
      this.questions.set(projectId, cached);
    }
    const attributes = await this.deps.attributes.get(tx, projectId);
    return projectCatalog(cached.part, attributes);
  }

  private async run(
    user: CurrentUser,
    ctx: RunContext,
    base: ReportDefinition,
    screen: ScreenFilters,
    subject: RunSubject,
    log: FastifyBaseLogger,
  ): Promise<ReportsResult<ReportResult>> {
    const projectId = ctx.scope.projectId;
    const definition = withScreen(base, screen);
    const checked = parseReportDefinition(definition);
    if (!checked.ok) return fail("invalid", `Screen filters: ${issuesMessage(checked)}`);
    const now = this.deps.now();
    let compiled: CompiledReport;
    try {
      compiled = compileReport(checked.value, {
        catalog: ctx.catalog,
        today: localDate(now, ctx.timezone),
        now,
        timezone: ctx.timezone,
        team: ctx.team,
        lastPullAt: this.deps.sync.lastPullAt,
      });
    } catch (err) {
      if (err instanceof CompileError) {
        return fail("invalid", err.path === "" ? err.message : `${err.path}: ${err.message}`);
      }
      throw err;
    }
    const queued = performance.now();
    let started = queued;
    const journal = (outcome: string, rows: number) =>
      log.info(
        {
          event: "reports.query",
          user_id: user.id,
          project_id: projectId,
          report: subject.reportId ?? "definition",
          template_key: subject.templateKey ?? null,
          view_index: subject.view,
          view: definition.view,
          sources: compiled.sources,
          heavy: compiled.heavy,
          wait_ms: Math.round(started - queued),
          ms: Math.round(performance.now() - started),
          rows,
          outcome,
        },
        "report query",
      );
    const release = compiled.heavy ? await this.heavy.acquire(projectId) : () => {};
    if (release === undefined) {
      started = performance.now();
      journal("busy", 0);
      return fail("busy");
    }
    started = performance.now();
    try {
      const rows = await this.deps.appDb.withContext(
        { tenantId: ctx.scope.tenantId, projectId, userId: user.id },
        async (tx) => {
          await tx.execute(
            sql`SELECT set_config('statement_timeout', ${String(this.deps.limits.timeoutMs)}, true)`,
          );
          return (await tx.execute<Record<string, unknown>>(compiled.query)).rows;
        },
        { accessMode: "read only" },
      );
      const result = this.result(compiled, rows, ctx);
      journal("ok", result.rows.length);
      return { ok: true, value: result };
    } catch (err) {
      if (isTimeout(err)) {
        journal("timeout", 0);
        return fail("too_heavy");
      }
      journal("error", 0);
      throw err;
    } finally {
      release();
    }
  }

  private result(
    compiled: CompiledReport,
    raw: Record<string, unknown>[],
    ctx: RunContext,
  ): ReportResult {
    const truncated = compiled.limit !== undefined && raw.length > compiled.limit;
    const kept = truncated ? raw.slice(0, compiled.limit) : raw;
    const labels: Record<string, string> = {};
    const rows = kept.map((r) => {
      for (const i of compiled.labelled) {
        const id = r[`c${i}`];
        const name = r[`l${i}`];
        if (typeof id === "string" && typeof name === "string") labels[id] = name;
      }
      return compiled.columns.map((_, i) => (r[`c${i}`] ?? null) as Cell);
    });
    const columns = compiled.columns.map((c) =>
      c.type === "cancel_reason" ? { ...c, options: Object.fromEntries(ctx.cancelReasons) } : c,
    );
    return { columns, rows, labels, truncated };
  }
}
