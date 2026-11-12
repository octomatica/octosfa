// Running reports for the admin app (task 5.4, ADR-0065 п. 7–10): who may run what, the field
// catalog with its cache, the screen's filters, the limits and the journal `reports.query`.
import {
  localizedReportViews,
  parseReportDefinition,
  REPORT_PARAMS,
  REPORT_TEMPLATE_PARAMS,
  type ReportDefinition,
  type ReportParseResult,
  type ReportTemplate,
  reportTemplateTitle,
  standardReportTemplates,
  type TemplateParam,
} from "@sfa/config";
import { type AppDatabase, and, eq, isNotNull, report, sql, type Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { currentLocale, messages } from "../../i18n/index.ts";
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
import { clientCatalog, clientView, hiddenFields } from "./client.ts";
import {
  type AnswersKey,
  type CompiledReport,
  CompileError,
  compileReport,
  type ReportColumn,
} from "./compiler.ts";
import { isCalendarDate, localDate } from "./dates.ts";
import {
  type HomeReport,
  type HomeRun,
  overdueTasks,
  type ProjectHome,
  productNames,
  projectHome,
  staffWithoutSync,
} from "./home.ts";
import { type ScreenFilters, withScreen } from "./screen.ts";
import { Semaphore } from "./semaphore.ts";
import {
  bindingProblem,
  candidates,
  missingParams,
  type ParamCandidate,
  type ReportParams,
  type ReportParamsChange,
  sameJson,
  standardViews,
  withAutoPicks,
} from "./standard.ts";

/**
 * Who runs reports in slice 5: Platform admin and the Project admin — the whole project, a
 * supervisor — their subtree (ADR-0065 п. 7), the observer — the whole project, only reports for
 * the client and without the fields hidden from them (ADR-0074 п. 1–3).
 */
export const REPORT_RUNNER_ROLES: readonly AdminRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
  "observer",
];

/** Who chooses the questions of standard reports: those who manage the project settings. */
export const REPORT_SETTINGS_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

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
  settings: Pick<
    ProjectSettings,
    | "timezone"
    | "cancelReasons"
    | "reportParams"
    | "setReportParams"
    | "hideStaffNames"
    | "setHideStaffNames"
    | "orders"
  >;
  sync: SyncState;
  now: () => Date;
  limits: ReportLimits;
}

export type ReportFailure =
  /** The project, or the report in it, is not visible to the user. */
  | "not_found"
  /** The user sees the project but not this: settings, or a report not for the client. */
  | "forbidden"
  /** A standard report whose required question is not chosen yet: `missing` names it. */
  | "not_configured"
  /** The definition or the screen's filters are refused: `message` says where and why. */
  | "invalid"
  /** `statement_timeout` (RFC-5 «Отчёт слишком тяжёлый»). */
  | "too_heavy"
  /** No place for a heavy query within the wait. */
  | "busy";

export type ReportsResult<T> =
  | { ok: true; value: T }
  | {
      ok: false;
      reason: ReportFailure;
      message?: string | undefined;
      missing?: TemplateParam[] | undefined;
    };

export type Cell = string | number | boolean | null;

export interface ReportResult {
  columns: ReportColumn[];
  rows: Cell[][];
  /** Names of the users, outlets and SKU in the rows, by id. */
  labels: Record<string, string>;
  /** There are more rows than the limit of the view. */
  truncated: boolean;
  /** «Answers»: the cursor of the next page (ADR-0087 п. 5); `null` — none. */
  nextCursor: string | null;
}

/** A view compiled for an export (ADR-0076 п. 2). */
/** One view of a report compiled for an export to Excel. */
export interface CompiledExportView {
  /** Index of the view in the report. */
  index: number;
  /** The view with the screen's filters, as compiled. */
  definition: ReportDefinition;
  compiled: CompiledReport;
}

export interface CompiledExport {
  scope: AdminProjectScope;
  /** Title of the report. */
  title: string;
  /** Views in the order of the screen (ADR-0076 п. 3); the photo feed has no table and is left out. */
  views: CompiledExportView[];
  catalog: ProjectCatalog;
  timezone: string;
  /** Today in the project's time zone (relative periods). */
  today: string;
}

/**
 * Order of the views on the report screen (ADR-0070): KPI, the main view, other tables, charts.
 * The admin app orders them the same way (`screenOrder` of apps/admin).
 */
export function screenOrder(views: readonly ReportDefinition[]): number[] {
  const rank = (i: number) => {
    const view = views[i]?.view;
    return view === "kpi" ? 0 : view === "chart" ? 3 : i === 0 ? 1 : 2;
  };
  return views.map((_, i) => i).sort((a, b) => rank(a) - rank(b) || a - b);
}

/** What the photo report may show to a user (ADR-0067 п. 5). */
export interface PhotoScope {
  scope: AdminProjectScope;
  /** A supervisor's subtree; `undefined` — the whole project. */
  team: string[] | undefined;
  /** The observer of a project with hidden staff names (ADR-0074 п. 4). */
  hideNames: boolean;
  /** Question labels by key: the latest published version that has the key. */
  questions: Map<string, string>;
}

/** A report of the project as the list shows it. */
export interface ReportEntry {
  id: string;
  /** Key of the standard template; `null` — an own report (slice 6). */
  templateKey: string | null;
  title: string;
  visibleToClient: boolean;
  /** Required parameters not chosen: the report says «choose the question in the settings». */
  missing: TemplateParam[];
  /** The views; while `missing` is not empty — the template's, with placeholders. */
  views: unknown[];
}

/** One parameter of the settings «Reports». */
export interface ReportParamSetting {
  /** The chosen key; `null` — none. */
  key: string | null;
  /** Its label: the question label or attribute name; `null` — none or no longer in the catalog. */
  label: string | null;
  /** What can be chosen. */
  candidates: ParamCandidate[];
}

export type ReportSettings = Record<TemplateParam, ReportParamSetting> & {
  /** «Hide staff names from the client» (ADR-0074 п. 5). */
  hideStaffNames: boolean;
};

/** A change of the settings «Reports»: a field left out (or `undefined`) keeps its value. */
export type ReportSettingsChange = ReportParamsChange & { hideStaffNames?: boolean | undefined };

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
  /** The observer's (ADR-0074 п. 2): fields they do not see; `undefined` — any other role. */
  hidden: ReadonlySet<string> | undefined;
  /** For the observer — without {@link RunContext.hidden}. */
  catalog: ProjectCatalog;
  cancelReasons: Map<string, string>;
}

let templates: Map<string, ReportTemplate> | undefined;

/** Key of the standard report «Orders» (task O.16): listed only while orders are on. */
export const ORDERS_TEMPLATE = "orders";

/** The standard templates by key. */
const TEMPLATES = () => {
  templates ??= new Map(standardReportTemplates().map((t) => [t.key, t]));
  return templates;
};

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
      async (tx) => {
        const full = await this.loadCatalog(tx, projectId);
        const hidden = await this.hiddenFor(tx, scope.value);
        return hidden === undefined ? full : clientCatalog(full, hidden);
      },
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
    cursor?: string,
  ): Promise<ReportsResult<ReportResult>> {
    const stored = await this.storedView(user, projectId, reportId, view);
    if (!stored.ok) return stored;
    const { ctx, definition, subject } = stored.value;
    return this.run(user, ctx, definition, screen, subject, log, cursor);
  }

  /**
   * Every view of a stored report compiled for an export to Excel (ADR-0076 п. 2–3): the rights,
   * scope and checks of a run, each view up to `rowLimit` rows; nothing is run.
   */
  async compileExport(
    user: CurrentUser,
    projectId: string,
    reportId: string,
    screen: ScreenFilters,
    rowLimit: number,
  ): Promise<ReportsResult<CompiledExport>> {
    const stored = await this.storedReport(user, projectId, reportId);
    if (!stored.ok) return stored;
    const { ctx, views: bases, title } = stored.value;
    const now = this.deps.now();
    const today = localDate(now, ctx.timezone);
    const views: CompiledExportView[] = [];
    for (const index of screenOrder(bases)) {
      const base = bases[index] as ReportDefinition;
      if (base.view === "photos") continue;
      const checked = parseReportDefinition(withScreen(base, screen));
      if (!checked.ok) return fail("invalid", `Screen filters: ${issuesMessage(checked)}`);
      try {
        const compiled = compileReport(checked.value, {
          catalog: ctx.catalog,
          today,
          now,
          timezone: ctx.timezone,
          team: ctx.team,
          lastPullAt: this.deps.sync.lastPullAt,
          rowLimit,
        });
        views.push({
          index,
          definition: checked.value,
          compiled: { ...compiled, columns: this.withOptions(compiled.columns, ctx) },
        });
      } catch (err) {
        if (err instanceof CompileError) {
          return fail("invalid", err.path === "" ? err.message : `${err.path}: ${err.message}`);
        }
        throw err;
      }
    }
    if (views.length === 0) return fail("invalid", messages().reports.noExcelView);
    return {
      ok: true,
      value: {
        scope: ctx.scope,
        title,
        views,
        catalog: ctx.catalog,
        timezone: ctx.timezone,
        today,
      },
    };
  }

  /** A view of a stored report with its run context, or why it cannot run. */
  private async storedView(
    user: CurrentUser,
    projectId: string,
    reportId: string,
    view: number,
  ): Promise<
    ReportsResult<{
      ctx: RunContext;
      definition: ReportDefinition;
      subject: RunSubject;
      title: string;
    }>
  > {
    const stored = await this.storedReport(user, projectId, reportId);
    if (!stored.ok) return stored;
    const { ctx, views, title, templateKey } = stored.value;
    if (view >= views.length) return fail("invalid", `body/view: the report has ${views.length}`);
    return {
      ok: true,
      value: {
        ctx,
        definition: views[view] as ReportDefinition,
        subject: { reportId, templateKey, view },
        title,
      },
    };
  }

  /** The views of a stored report with its run context and title, or why it cannot run. */
  private async storedReport(
    user: CurrentUser,
    projectId: string,
    reportId: string,
  ): Promise<
    ReportsResult<{
      ctx: RunContext;
      views: ReportDefinition[];
      templateKey: string | null;
      title: string;
    }>
  > {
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
    const template = TEMPLATES().get(loaded.row.templateKey ?? "");
    if (loaded.ctx.hidden !== undefined && template?.visible_to_client !== true) {
      return fail("forbidden", messages().reports.notForClient);
    }
    const missing = template === undefined ? [] : missingParams(template, loaded.row.views);
    if (missing.length > 0) {
      return {
        ok: false,
        reason: "not_configured",
        message: messages().reports.chooseQuestion(missing),
        missing,
      };
    }
    const stored = Array.isArray(loaded.row.views) ? (loaded.row.views as unknown[]) : [];
    // Texts of a standard report in the language of the request (ADR-0094 п. 8).
    const raw =
      template === undefined ? stored : localizedReportViews(template, stored, currentLocale());
    const { hidden } = loaded.ctx;
    const views: ReportDefinition[] = [];
    for (const v of raw) {
      const parsed = parseReportDefinition(v);
      if (!parsed.ok) return fail("invalid", `Stored report: ${issuesMessage(parsed)}`);
      // The observer sees views without the fields hidden from the client (ADR-0074 п. 3).
      views.push(hidden === undefined ? parsed.value : clientView(parsed.value, hidden));
    }
    const title =
      template === undefined
        ? (views[0]?.title ?? messages().reportTexts.report)
        : reportTemplateTitle(template, currentLocale());
    return {
      ok: true,
      value: { ctx: loaded.ctx, views, templateKey: loaded.row.templateKey, title },
    };
  }

  /** A definition from the request (templates, the builder of slice 6) with the screen's filters. */
  async runDefinition(
    user: CurrentUser,
    projectId: string,
    definition: unknown,
    screen: ScreenFilters,
    log: FastifyBaseLogger,
    cursor?: string,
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
    return this.run(user, ctx, parsed.value, screen, { view: 0 }, log, cursor);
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
        const hideNames =
          scope.role === "observer" &&
          ((await this.deps.settings.hideStaffNames(tx, projectId)) ?? false);
        const catalog = await this.loadCatalog(tx, projectId);
        const questions = new Map<string, string>();
        for (const f of catalog.fields.values()) {
          if (f.id.startsWith("q.")) questions.set(f.id.slice(2), f.label);
        }
        return { scope, team, hideNames, questions };
      },
      { accessMode: "read only" },
    );
    return { ok: true, value };
  }

  /**
   * Reports of the project (ADR-0066 п. 3): the standard ones by their order, created and brought
   * up to the templates and the chosen questions first, then own reports (slice 6).
   */
  async listReports(user: CurrentUser, projectId: string): Promise<ReportsResult<ReportEntry[]>> {
    const scope = await this.allowed(user, projectId);
    if (!scope.ok) return scope;
    const entries = await this.deps.appDb.withContext(
      { tenantId: scope.value.tenantId, projectId, userId: user.id },
      async (tx) => {
        await this.syncStandard(tx, scope.value, await this.loadCatalog(tx, projectId));
        const rows = await tx
          .select({ id: report.id, templateKey: report.templateKey, views: report.views })
          .from(report)
          .where(eq(report.projectId, projectId))
          .orderBy(report.createdAt, report.id);
        // «Orders» is listed while orders are on, as the menu item «Orders» (ADR-0140 п. 7); by a
        // link it runs either way: orders accepted earlier stay in the marts.
        const orders = (await this.deps.settings.orders(tx, projectId))?.enabled === true;
        const all = rows
          .flatMap((r) => this.entry(r))
          .filter((e) => orders || e.templateKey !== ORDERS_TEMPLATE);
        const hidden = await this.hiddenFor(tx, scope.value);
        if (hidden === undefined) return all;
        // The observer: reports for the client, their views as the observer runs them (п. 3).
        return all
          .filter((e) => e.visibleToClient)
          .map((e) => ({
            ...e,
            views: e.views.map((v) =>
              v !== null && typeof v === "object" ? clientView(v as ReportDefinition, hidden) : v,
            ),
          }));
      },
    );
    const order = (e: ReportEntry) =>
      TEMPLATES().get(e.templateKey ?? "")?.order ?? Number.MAX_SAFE_INTEGER;
    return { ok: true, value: entries.sort((a, b) => order(a) - order(b)) };
  }

  /**
   * The home page of the project (task 5.10, ADR-0073): the standard reports brought up to date
   * first, as the list does, then their numbers for the current month and «Needs attention».
   */
  async home(
    user: CurrentUser,
    projectId: string,
    log: FastifyBaseLogger,
  ): Promise<ReportsResult<ProjectHome>> {
    const allowed = await this.allowed(user, projectId);
    if (!allowed.ok) return allowed;
    const scope = allowed.value;
    const now = this.deps.now();
    const loaded = await this.deps.appDb.withContext(
      { tenantId: scope.tenantId, projectId, userId: user.id },
      async (tx) => {
        const ctx = await this.context(tx, user, scope);
        await this.syncStandard(tx, scope, ctx.catalog);
        const rows = await tx
          .select({ id: report.id, templateKey: report.templateKey, views: report.views })
          .from(report)
          .where(and(eq(report.projectId, projectId), isNotNull(report.templateKey)));
        const today = localDate(now, ctx.timezone);
        const attention = {
          projectId,
          today,
          now,
          team: ctx.team,
          userId: user.id,
          lastPullAt: this.deps.sync.lastPullAt,
        };
        // The observer gets only the OOS rows (Г13): staff and tasks are the agency's.
        if (ctx.hidden !== undefined) return { ctx, rows, today, noSync: [], tasks: [] };
        const noSync = await staffWithoutSync(tx, attention);
        const tasks = await overdueTasks(tx, attention);
        return { ctx, rows, today, noSync, tasks };
      },
    );
    const reports = new Map<string, HomeReport>();
    for (const r of loaded.rows) {
      const template = TEMPLATES().get(r.templateKey ?? "");
      if (template === undefined || r.templateKey === null) continue;
      const views = Array.isArray(r.views) ? (r.views as unknown[]) : [];
      reports.set(r.templateKey, { id: r.id, views, missing: missingParams(template, views) });
    }
    const run = async (
      def: ReportDefinition,
      screen: ScreenFilters,
      from: HomeReport,
    ): Promise<HomeRun> => {
      const subject = { reportId: from.id, templateKey: "home", view: 0 };
      const { hidden } = loaded.ctx;
      const view = hidden === undefined ? def : clientView(def, hidden);
      const result = await this.run(user, loaded.ctx, view, screen, subject, log);
      if (result.ok) return { ok: true, rows: result.value.rows };
      if (result.reason === "invalid")
        log.warn({ project_id: projectId, message: result.message }, "home: invalid view");
      return {
        ok: false,
        state: result.reason === "not_configured" ? "not_configured" : "unavailable",
      };
    };
    const home = await projectHome(
      { today: loaded.today, reports, run, noSync: loaded.noSync, overdueTasks: loaded.tasks },
      (ids) =>
        this.deps.appDb.withContext(
          { tenantId: scope.tenantId, projectId, userId: user.id },
          (tx) => productNames(tx, projectId, ids),
          { accessMode: "read only" },
        ),
    );
    if (loaded.ctx.hidden === undefined) return { ok: true, value: home };
    return { ok: true, value: clientHome(home, loaded.rows) };
  }

  /** The settings «Reports» (В4); with `change`, checks and saves it first. */
  async reportSettings(
    user: CurrentUser,
    projectId: string,
    change?: ReportSettingsChange,
  ): Promise<ReportsResult<ReportSettings>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (scope === undefined) return fail("not_found");
    if (!REPORT_SETTINGS_ROLES.includes(scope.role)) return fail("forbidden");
    return this.deps.appDb.withContext(
      { tenantId: scope.tenantId, projectId, userId: user.id },
      async (tx): Promise<ReportsResult<ReportSettings>> => {
        const catalog = await this.loadCatalog(tx, projectId);
        if (change !== undefined) {
          const { hideStaffNames, ...paramsChange } = change;
          const stored = (await this.deps.settings.reportParams(tx, projectId)) ?? {};
          // A key already chosen stays valid after its question left the config (ADR-0066 п. 2).
          const problems = Object.entries(paramsChange).flatMap(([param, key]) => {
            if (key === null || key === undefined || stored[param] === key) return [];
            const problem = bindingProblem(catalog, param as TemplateParam, key);
            return problem === undefined ? [] : [`body/${param}: ${problem}`];
          });
          if (problems.length > 0) return fail("invalid", problems.join("; "));
          const merged = { ...stored };
          for (const [param, key] of Object.entries(paramsChange)) {
            if (key !== undefined) merged[param] = key;
          }
          await this.deps.settings.setReportParams(tx, projectId, merged);
          if (hideStaffNames !== undefined) {
            await this.deps.settings.setHideStaffNames(tx, projectId, hideStaffNames);
          }
        }
        const params = await this.syncStandard(tx, scope, catalog);
        const settings = Object.fromEntries(
          REPORT_TEMPLATE_PARAMS.map((param) => {
            const key = params[param] ?? null;
            const found = candidates(catalog, param);
            const prefix = REPORT_PARAMS[param].kind === "question" ? "q." : "attr.product.";
            const field = key === null ? undefined : catalog.fields.get(`${prefix}${key}`);
            return [param, { key, label: field?.label ?? null, candidates: found }];
          }),
        ) as Record<TemplateParam, ReportParamSetting>;
        const hideStaffNames = (await this.deps.settings.hideStaffNames(tx, projectId)) ?? false;
        return { ok: true, value: { ...settings, hideStaffNames } };
      },
    );
  }

  /**
   * Brings the standard reports of the project up to the templates and the chosen parameters,
   * choosing single fitting questions first (ADR-0066 п. 2–3). Writes only what differs; two
   * requests at once write the same rows. Returns the parameters.
   */
  private async syncStandard(
    tx: Transaction,
    scope: AdminProjectScope,
    catalog: ProjectCatalog,
  ): Promise<ReportParams> {
    const projectId = scope.projectId;
    const stored = ((await this.deps.settings.reportParams(tx, projectId)) ?? {}) as ReportParams;
    const { params, changed } = withAutoPicks(catalog, stored);
    if (changed) await this.deps.settings.setReportParams(tx, projectId, params);
    const rows = await tx
      .select({ id: report.id, templateKey: report.templateKey, views: report.views })
      .from(report)
      .where(and(eq(report.projectId, projectId), isNotNull(report.templateKey)));
    const existing = new Map(rows.map((r) => [r.templateKey, r]));
    for (const template of standardReportTemplates()) {
      const views = standardViews(template, params);
      const row = existing.get(template.key);
      if (row === undefined) {
        await tx
          .insert(report)
          .values({ tenantId: scope.tenantId, projectId, templateKey: template.key, views })
          .onConflictDoNothing({ target: [report.projectId, report.templateKey] });
      } else if (!sameJson(row.views, views)) {
        await tx.update(report).set({ views, updatedAt: sql`now()` }).where(eq(report.id, row.id));
      }
    }
    return params;
  }

  /** A row of the list; a report of a template removed from the repository is not listed. */
  private entry(r: { id: string; templateKey: string | null; views: unknown }): ReportEntry[] {
    const views = Array.isArray(r.views) ? (r.views as unknown[]) : [];
    if (r.templateKey === null) {
      const first = views[0] as { title?: unknown } | undefined;
      const title = typeof first?.title === "string" ? first.title : "";
      return [{ id: r.id, templateKey: null, title, visibleToClient: false, missing: [], views }];
    }
    const template = TEMPLATES().get(r.templateKey);
    if (template === undefined) return [];
    const locale = currentLocale();
    return [
      {
        id: r.id,
        templateKey: r.templateKey,
        title: reportTemplateTitle(template, locale),
        visibleToClient: template.visible_to_client,
        missing: missingParams(template, views),
        views: localizedReportViews(template, views, locale),
      },
    ];
  }

  /** The user's scope in the project if they may run its reports (ADR-0065 п. 7). */
  async allowed(user: CurrentUser, projectId: string): Promise<ReportsResult<AdminProjectScope>> {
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
    const full = await this.loadCatalog(tx, scope.projectId);
    const hidden = await this.hiddenFor(tx, scope);
    const catalog = hidden === undefined ? full : clientCatalog(full, hidden);
    const reasons = await this.deps.settings.cancelReasons(tx, scope.projectId);
    return {
      scope,
      timezone,
      team,
      hidden,
      catalog,
      cancelReasons: new Map(reasons.map((r) => [r.key, r.name])),
    };
  }

  /** Fields the observer does not see (ADR-0074 п. 2); `undefined` — not the observer. */
  private async hiddenFor(
    tx: Transaction,
    scope: AdminProjectScope,
  ): Promise<ReadonlySet<string> | undefined> {
    if (scope.role !== "observer") return undefined;
    return hiddenFields((await this.deps.settings.hideStaffNames(tx, scope.projectId)) ?? false);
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
    cursor?: string,
  ): Promise<ReportsResult<ReportResult>> {
    const projectId = ctx.scope.projectId;
    const definition = withScreen(base, screen);
    const checked = parseReportDefinition(definition);
    if (!checked.ok) return fail("invalid", `Screen filters: ${issuesMessage(checked)}`);
    let after: AnswersKey | undefined;
    if (cursor !== undefined) {
      if (checked.value.view !== "answers") {
        return fail("invalid", "body/cursor: only the report «Answers» has pages");
      }
      after = decodeCursor(cursor);
      if (after === undefined) return fail("invalid", "body/cursor: not a cursor of «Answers»");
    }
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
        after,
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
    const last = rows.at(-1);
    const keys = compiled.keyColumns;
    const nextCursor =
      truncated && keys !== undefined && last !== undefined ? encodeCursor(last, keys) : null;
    return {
      columns: this.withOptions(compiled.columns, ctx),
      rows,
      labels,
      truncated,
      nextCursor,
    };
  }

  /** Names of the cancellation reasons on their column. */
  private withOptions(columns: ReportColumn[], ctx: RunContext): ReportColumn[] {
    return columns.map((c) =>
      c.type === "cancel_reason" ? { ...c, options: Object.fromEntries(ctx.cancelReasons) } : c,
    );
  }
}

/** The cursor of the page after `row` of «Answers»: its key, base64url of a JSON array. */
export function encodeCursor(row: Cell[], keys: readonly [number, number, number, number]): string {
  const key = keys.map((i) => row[i] ?? "");
  return Buffer.from(JSON.stringify(key)).toString("base64url");
}

const CURSOR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key of a cursor from {@link encodeCursor}; anything else — `undefined`. */
export function decodeCursor(cursor: string): AnswersKey | undefined {
  let key: unknown;
  try {
    key = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
  if (!Array.isArray(key) || key.length !== 4 || !key.every((v) => typeof v === "string")) {
    return undefined;
  }
  const [date, visitId, question, product] = key as [string, string, string, string];
  if (!isCalendarDate(date) || !CURSOR_UUID.test(visitId) || question === "") return undefined;
  if (product !== "" && !CURSOR_UUID.test(product)) return undefined;
  return { date, visitId, question, product };
}

/**
 * The home page as the observer gets it (ADR-0074 п. 1): only the OOS rows of «Needs attention»,
 * and no link to a report that is not for the client (the numbers stay).
 */
function clientHome(
  home: ProjectHome,
  reports: { id: string; templateKey: string | null }[],
): ProjectHome {
  const forClient = new Set(
    reports
      .filter((r) => TEMPLATES().get(r.templateKey ?? "")?.visible_to_client === true)
      .map((r) => r.id),
  );
  const link = (id: string | null) => (id !== null && forClient.has(id) ? id : null);
  return {
    ...home,
    tiles: home.tiles.map((t) => ({ ...t, reportId: link(t.reportId) })),
    visitsByDay: { ...home.visitsByDay, reportId: link(home.visitsByDay.reportId) },
    oosByWeek: { ...home.oosByWeek, reportId: link(home.oosByWeek.reportId) },
    attention: {
      ...home.attention,
      items: home.attention.items.filter((i) => i.kind === "oos_growth"),
      oosReportId: link(home.attention.oosReportId),
      activityReportId: link(home.attention.activityReportId),
    },
  };
}
