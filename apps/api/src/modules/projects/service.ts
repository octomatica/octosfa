// Tenants and projects (task 0.10, RFC-0 «Тенантность и доступ», ADR-0001, ADR-0003).
// Results are plain values; routes.ts turns them into HTTP responses.
import type { AppDatabase } from "@sfa/db";
import type { CurrentUser, MembershipRole } from "../auth/index.ts";
import type { ProjectAccess } from "./access.ts";
import {
  type CancelReason,
  type CancelReasonChange,
  type CancelReasonWrite,
  createCancelReason,
  listCancelReasons,
  updateCancelReason,
} from "./cancel-reasons.ts";
import {
  createTenant,
  listTenants,
  type PlatformDatabase,
  type TenantRow,
  tenantIdOfProject,
} from "./platform/store.ts";
import { ProjectRepository, type ProjectRow } from "./repository.ts";
import {
  type DeviceSettings,
  type DeviceSettingsChange,
  deviceSettings,
  updateDeviceSettings,
} from "./settings.ts";

export type { CancelReason, CancelReasonChange, DeviceSettings, ProjectRow, TenantRow };

/**
 * A change of the cancellation reasons: their own refusals or those of the settings. `not_found` —
 * no such project or no such reason in it: one answer for both.
 */
export type CancelReasonResult = CancelReasonWrite | { ok: false; reason: "forbidden" };

/** Who reads and changes the settings of a project (ADR-0031 п. 8): everyone else — 403. */
const SETTINGS_EDITORS: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** Role of a user in a project for the admin app; Platform admin is not a project role. */
export type AdminRole = MembershipRole | "platform_admin";

/** A project the user may see in the admin app: the tenant to read it under and the user's role. */
export interface AdminProjectScope {
  tenantId: string;
  projectId: string;
  role: AdminRole;
}

export type Result<T> =
  | { ok: true; value: T }
  /** Not Platform admin. */
  | { ok: false; reason: "forbidden" }
  /** The tenant or project does not exist or is not visible to the user: one answer for both. */
  | { ok: false; reason: "not_found" }
  /** The name is taken (ADR-0003). */
  | { ok: false; reason: "name_taken" }
  /** The time zone is not in the IANA database (ADR-0003). */
  | { ok: false; reason: "invalid_timezone" };

export interface ProjectsServiceDeps {
  appDb: AppDatabase;
  platformDb: PlatformDatabase;
  access: ProjectAccess;
}

const forbidden = { ok: false, reason: "forbidden" } as const;
const notFound = { ok: false, reason: "not_found" } as const;
const nameTaken = { ok: false, reason: "name_taken" } as const;
const invalidTimezone = { ok: false, reason: "invalid_timezone" } as const;

export class ProjectsService {
  private readonly deps: ProjectsServiceDeps;
  private readonly projects: ProjectRepository;

  constructor(deps: ProjectsServiceDeps) {
    this.deps = deps;
    this.projects = new ProjectRepository(deps.appDb);
  }

  async listTenants(user: CurrentUser): Promise<Result<TenantRow[]>> {
    if (!this.deps.access.canManageTenants(user)) return forbidden;
    return { ok: true, value: await listTenants(this.deps.platformDb) };
  }

  async createTenant(user: CurrentUser, name: string): Promise<Result<TenantRow>> {
    if (!this.deps.access.canManageTenants(user)) return forbidden;
    try {
      return { ok: true, value: await createTenant(this.deps.platformDb, name) };
    } catch (err) {
      if (isUniqueViolation(err, "tenant_name_unique")) return nameTaken;
      throw err;
    }
  }

  async listProjects(user: CurrentUser, tenantId: string): Promise<Result<ProjectRow[]>> {
    const filter = this.deps.access.projectsOf(user, tenantId);
    if (!filter) return notFound;
    const ctx = { tenantId: filter.tenantId, userId: user.id };
    // An empty list of an existing tenant and a missing tenant are different answers.
    if (!filter.ids && !(await this.projects.tenantExists(ctx))) return notFound;
    return { ok: true, value: await this.projects.list(ctx, filter.ids) };
  }

  async createProject(
    user: CurrentUser,
    tenantId: string,
    values: { name: string; timezone: string },
  ): Promise<Result<ProjectRow>> {
    if (!this.deps.access.canManageTenants(user)) return forbidden;
    const ctx = { tenantId, userId: user.id };
    if (!(await this.projects.tenantExists(ctx))) return notFound;
    try {
      const row = await this.projects.create(ctx, values);
      return row ? { ok: true, value: row } : invalidTimezone;
    } catch (err) {
      if (isUniqueViolation(err, "project_tenant_name_unique")) return nameTaken;
      throw err;
    }
  }

  /**
   * The tenant and the user's role in a project they may see in the admin app; `undefined` if the
   * project does not exist or is not visible (one answer for both). Used by other modules' admin
   * routes under `/projects/{projectId}/…`.
   */
  async adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined> {
    if (this.deps.access.canManageTenants(user)) {
      const tenantId = await tenantIdOfProject(this.deps.platformDb, projectId);
      return tenantId ? { tenantId, projectId, role: "platform_admin" } : undefined;
    }
    const own = this.deps.access.roleInProject(user, projectId);
    return own ? { ...own, projectId } : undefined;
  }

  async getProject(user: CurrentUser, projectId: string): Promise<Result<ProjectRow>> {
    // Platform admin works with any tenant (ADR-0001): its tenant is looked up across tenants, the
    // project itself is read under sfa_app with that tenant, like for everyone else.
    const tenantId = this.deps.access.canManageTenants(user)
      ? await tenantIdOfProject(this.deps.platformDb, projectId)
      : this.deps.access.tenantOfProject(user, projectId);
    if (!tenantId) return notFound;
    const row = await this.projects.get({ tenantId, projectId, userId: user.id }, projectId);
    return row ? { ok: true, value: row } : notFound;
  }

  /**
   * Settings of the project for devices (ADR-0031 п. 8); with `change`, changes them first.
   * Platform admin and the Project admin of the project; other roles of the admin app — 403, a
   * project the user does not see — 404.
   */
  async deviceSettings(
    user: CurrentUser,
    projectId: string,
    change?: DeviceSettingsChange,
  ): Promise<Result<DeviceSettings>> {
    const scope = await this.settingsScope(user, projectId);
    if (!scope.ok) return scope;
    const value = await this.deps.appDb.withContext(scope.value, (tx) =>
      change ? updateDeviceSettings(tx, projectId, change) : deviceSettings(tx, projectId),
    );
    // Under the wrong tenant (a bug in the checks) RLS hides the project.
    return value ? { ok: true, value } : notFound;
  }

  /** Cancellation reasons of the project (ADR-0043), deactivated ones included; same rights. */
  async cancelReasons(user: CurrentUser, projectId: string): Promise<Result<CancelReason[]>> {
    const scope = await this.settingsScope(user, projectId);
    if (!scope.ok) return scope;
    const value = await this.deps.appDb.withContext(scope.value, (tx) =>
      listCancelReasons(tx, projectId),
    );
    return { ok: true, value };
  }

  async createCancelReason(
    user: CurrentUser,
    projectId: string,
    values: { key: string; name: string },
  ): Promise<CancelReasonResult> {
    const scope = await this.settingsScope(user, projectId);
    if (!scope.ok) return scope;
    return this.deps.appDb.withContext(scope.value, (tx) =>
      createCancelReason(tx, scope.value, values),
    );
  }

  async updateCancelReason(
    user: CurrentUser,
    projectId: string,
    reasonId: string,
    change: CancelReasonChange,
  ): Promise<CancelReasonResult> {
    const scope = await this.settingsScope(user, projectId);
    if (!scope.ok) return scope;
    return this.deps.appDb.withContext(scope.value, (tx) =>
      updateCancelReason(tx, projectId, reasonId, change),
    );
  }

  /**
   * Context of a project whose settings the user manages: Platform admin and the Project admin of
   * the project; other roles of the admin app — 403, a project the user does not see — 404.
   */
  private async settingsScope(
    user: CurrentUser,
    projectId: string,
  ): Promise<
    | { ok: true; value: { tenantId: string; projectId: string; userId: string } }
    | typeof notFound
    | typeof forbidden
  > {
    const scope = await this.adminScope(user, projectId);
    if (!scope) return notFound;
    if (!SETTINGS_EDITORS.includes(scope.role)) return forbidden;
    return { ok: true, value: { tenantId: scope.tenantId, projectId, userId: user.id } };
  }
}

/** Postgres unique violation (23505) of `constraint`; drizzle wraps driver errors in `cause`. */
export function isUniqueViolation(err: unknown, constraint: string): boolean {
  for (let e = err; e instanceof Error; e = e.cause) {
    const { code, constraint: name } = e as Error & { code?: unknown; constraint?: unknown };
    if (code === "23505" && name === constraint) return true;
  }
  return false;
}
