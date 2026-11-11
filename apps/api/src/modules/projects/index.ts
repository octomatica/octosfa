// Module `projects`: tenants and projects (task 0.10, ADR-0001, ADR-0003).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { AppDatabase, Transaction as AppTransaction, SQL } from "@sfa/db";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { APP_ROLES, type Auth, type CurrentUser, type MembershipRole } from "../auth/index.ts";
import { type ProjectAccess, projectAccess } from "./access.ts";
import { type CancelReason, listCancelReasons } from "./cancel-reasons.ts";
import { getMember, listMembers, type MemberRow, memberNameSql } from "./members.ts";
import { subtree } from "./org.ts";
import {
  findProject,
  liveProjects,
  type PlatformDatabase,
  type ProjectName,
  type ProjectRef,
  type ProjectSummary,
  projectName,
  projectNames,
  type Transaction,
  tenantIdOfProject,
} from "./platform/store.ts";
import {
  currentConfigVersionId,
  type ProjectAccount,
  type ProjectMember,
  ProjectRepository,
  type ProjectRow,
  setCurrentConfigVersion,
} from "./repository.ts";
import { adminRoutes } from "./routes.ts";
import { type AdminProjectScope, ProjectsService } from "./service.ts";
import {
  type DeviceSettings,
  deviceSettings,
  editWindowHours,
  hasCancelReason,
  hideStaffNames,
  type LocationLogSettings,
  type LocationLogSettingsChange,
  locationLogSettings,
  type MessengerSettings,
  type MessengerSettingsChange,
  type MobileSettings,
  messengerSettings,
  mobileSettings,
  nextOrderNumber,
  type OrderAcceptSettings,
  type OrderSettings,
  type OrderSettingsChange,
  orderAcceptSettings,
  orderSettings,
  photoRetentionMonths,
  projectTimezone,
  reportParams,
  setHideStaffNames,
  setPhotoRetentionMonths,
  setReportParams,
  updateLocationLogSettings,
  updateMessengerSettings,
  updateOrderSettings,
} from "./settings.ts";
import { UsersService } from "./users.ts";
import { type ImportFiles, UsersImport } from "./users-import.ts";
import { usersRoutes } from "./users-routes.ts";

export { ADMIN_PROJECT_ROLES, type ProjectAccess, type ProjectFilter } from "./access.ts";
export type { CancelReason } from "./cancel-reasons.ts";
export type { ProjectName, ProjectRef, ProjectSummary } from "./platform/store.ts";
export type { ProjectAccount, ProjectMember, ProjectRow } from "./repository.ts";
export type { AdminProjectScope, AdminRole } from "./service.ts";
export type {
  CancelReasonEntry,
  DeviceSettings,
  LocationLogSettings,
  LocationLogSettingsChange,
  MessengerSettings,
  MessengerSettingsChange,
  MobileOrderSettings,
  MobileSettings,
  OrderAcceptSettings,
  OrderSettings,
  OrderSettingsChange,
} from "./settings.ts";
export { hiddenStaffName } from "./settings.ts";
export { hasIanaShape } from "./timezone.ts";

/**
 * The link of a project to its current visit-config version, for `config` (task 1.4). Both run in
 * the caller's transaction of the sfa_app pool with the project's context.
 */
export const currentConfigVersion = {
  get: currentConfigVersionId,
  set: setCurrentConfigVersion,
};

/**
 * The org structure of a project for other modules (Г1, ADR-0051 п. 1): `subtree` — the user and
 * everyone reporting to them at any depth, deactivated included; empty if not a member. Runs in the
 * caller's transaction of the sfa_app pool with the project's context (RLS hides other tenants;
 * visibility inside a tenant is this rule, not RLS — ADR-0008). `visits`, `tasks`, `sync` and the
 * reports of slice 5 use it.
 */
export interface OrgStructure {
  subtree(tx: AppTransaction, projectId: string, userId: string): Promise<string[]>;
  /** One member of the project; `undefined` — not a member. */
  member(tx: AppTransaction, projectId: string, userId: string): Promise<OrgMember | undefined>;
  /** Every member of the project, by name (names of task authors and assignees, ADR-0054). */
  members(tx: AppTransaction, projectId: string): Promise<OrgMember[]>;
  /**
   * The name of `userId` (an SQL expression) as a member of the context project, `NULL` if not a
   * member: a fragment of a query that runs later, as sfa_app with the project's context (the
   * order export of the worker, ADR-0136 п. 5), so the query holds ids only, not names.
   */
  memberNameSql(userId: SQL): SQL;
}

/** A member of a project as other modules see it: no email. */
export interface OrgMember {
  id: string;
  name: string;
  role: MembershipRole;
  supervisorId: string | null;
  deactivated: boolean;
}

const orgMember = (m: MemberRow): OrgMember => ({
  id: m.id,
  name: m.name,
  role: m.role,
  supervisorId: m.supervisorId,
  deactivated: m.deactivatedAt !== null,
});

export const orgStructure: OrgStructure = {
  subtree,
  member: async (tx, projectId, userId) => {
    const m = await getMember(tx, projectId, userId);
    return m && orgMember(m);
  },
  members: async (tx, projectId) => (await listMembers(tx, projectId)).map(orgMember),
  memberNameSql,
};

/**
 * What `auth` needs from `projects` at mobile sign-in: the project name for the response
 * (ADR-0002). Runs inside the sign-in transaction of the sfa_platform pool.
 */
export interface ProjectDirectory {
  projectName(tx: Transaction, projectId: string): Promise<string | undefined>;
}

export const projectDirectory: ProjectDirectory = { projectName };

/**
 * Names of projects and their clients through the sfa_platform pool, for screens across clients
 * («App versions», task 7.7): no tenant context, so a Platform admin reading them is not access to
 * client data (ADR-0085).
 */
export interface ProjectNames {
  projectNames(db: PlatformDatabase, projectIds: readonly string[]): Promise<ProjectName[]>;
}

export const projectNameDirectory: ProjectNames = { projectNames };

/**
 * Project settings for other modules, read inside their transaction of the sfa_app pool with the
 * project context (RLS hides other projects).
 */
export interface ProjectSettings {
  /** Photo retention in months (`expires_at` of an uploaded photo, RFC-1 «Фото»). */
  photoRetentionMonths(
    tx: AppTransaction,
    projectId: string,
    options?: { share?: boolean },
  ): Promise<number | undefined>;
  /**
   * Sets the photo retention, returns the previous one (`undefined` — no such project); written by
   * `visits`, which moves the terms of the photos with it (task 7.4, ADR-0086).
   */
  setPhotoRetentionMonths(
    tx: AppTransaction,
    projectId: string,
    months: number,
  ): Promise<number | undefined>;
  /** IANA time zone of the project: «today» and the end of a task's due date (ADR-0054 п. 4). */
  timezone(tx: AppTransaction, projectId: string): Promise<string | undefined>;
  /** Settings for devices, sent in the mobile pull (ADR-0031 п. 8). */
  deviceSettings(tx: AppTransaction, projectId: string): Promise<DeviceSettings | undefined>;
  /** Device settings, cancellation reasons and time zone for the mobile pull (ADR-0041 п. 4). */
  mobileSettings(
    tx: AppTransaction,
    projectId: string,
    userId: string,
  ): Promise<MobileSettings | undefined>;
  /** Hours after the midnight following the day of a visit while it can be corrected (RFC-4). */
  editWindowHours(tx: AppTransaction, projectId: string): Promise<number | undefined>;
  /** Whether the project has this cancellation reason, deactivated ones included (ADR-0036 п. 5). */
  hasCancelReason(tx: AppTransaction, projectId: string, key: string): Promise<boolean>;
  /** All cancellation reasons of the project with their names, deactivated ones included. */
  cancelReasons(tx: AppTransaction, projectId: string): Promise<CancelReason[]>;
  /**
   * Keys of the parameters of standard reports, chosen in the settings «Reports» (ADR-0066 п. 2);
   * read and written by `reports`, which checks them against its field catalog. Reading locks the
   * project row until the end of the transaction.
   */
  reportParams(
    tx: AppTransaction,
    projectId: string,
  ): Promise<Record<string, string | null> | undefined>;
  setReportParams(
    tx: AppTransaction,
    projectId: string,
    params: Record<string, string | null>,
  ): Promise<void>;
  /** «Hide staff names from the client» (ADR-0074 п. 5); read by `reports` and `visits`. */
  hideStaffNames(tx: AppTransaction, projectId: string): Promise<boolean | undefined>;
  setHideStaffNames(tx: AppTransaction, projectId: string, hide: boolean): Promise<void>;
  /** The switch and the retention of the messenger (ADR-0100 п. 7, 8); read by `chat`. */
  messenger(
    tx: AppTransaction,
    projectId: string,
    options?: { share?: boolean },
  ): Promise<MessengerSettings | undefined>;
  /**
   * Changes the switch and the terms of the messenger, returns them before and after; written by
   * `chat`, which moves the terms of messages and files with it (task M.6). `media_longer` — the
   * files would outlive the messages.
   */
  setMessenger(
    tx: AppTransaction,
    projectId: string,
    change: MessengerSettingsChange,
  ): Promise<
    { previous: MessengerSettings; current: MessengerSettings } | "media_longer" | undefined
  >;
  /**
   * The switch and the term of the location log (ADR-0124 п. 9); read by `location`, with `share`
   * when points are stored.
   */
  locationLog(
    tx: AppTransaction,
    projectId: string,
    options?: { share?: boolean },
  ): Promise<LocationLogSettings | undefined>;
  /** Changes them and returns them; written by `location` (task L.3). */
  setLocationLog(
    tx: AppTransaction,
    projectId: string,
    change: LocationLogSettingsChange,
  ): Promise<LocationLogSettings | undefined>;
  /** Right, switches, VAT rate and time zone for accepting an order (`orders`, task O.7). */
  orderAcceptSettings(
    tx: AppTransaction,
    projectId: string,
    userId: string,
  ): Promise<OrderAcceptSettings | undefined>;
  /** «Заказы» of the project settings in the admin (`orders`, task O.9, ADR-0135). */
  orders(tx: AppTransaction, projectId: string): Promise<OrderSettings | undefined>;
  /** Changes them under the row lock; on without a VAT rate — `vat_rate_required`. */
  setOrders(
    tx: AppTransaction,
    projectId: string,
    change: OrderSettingsChange,
  ): Promise<OrderSettings | "vat_rate_required" | undefined>;
  /** The next order number of the project, taken in the caller's transaction (ADR-0128 п. 4). */
  nextOrderNumber(tx: AppTransaction, projectId: string): Promise<number>;
}

export const projectSettings: ProjectSettings = {
  photoRetentionMonths,
  setPhotoRetentionMonths,
  timezone: projectTimezone,
  deviceSettings,
  mobileSettings,
  editWindowHours,
  hasCancelReason,
  cancelReasons: listCancelReasons,
  reportParams,
  setReportParams,
  hideStaffNames,
  setHideStaffNames,
  messenger: messengerSettings,
  setMessenger: updateMessengerSettings,
  locationLog: locationLogSettings,
  setLocationLog: updateLocationLogSettings,
  orderAcceptSettings,
  orders: orderSettings,
  setOrders: updateOrderSettings,
  nextOrderNumber,
};

/**
 * What the operator command «add a user to a project» (ADR-0004, task 0.13) needs from
 * `projects`: the project by id across tenants (sfa_platform), and the membership written inside
 * the project's tenant (sfa_app with the tenant context — no new rights for sfa_platform).
 */
export interface ProjectMembers {
  /** The project by id or by client and project names; `undefined` if there is no such project. */
  find(ref: ProjectRef): Promise<ProjectSummary | undefined>;
  /** `false` if the user is already a member of the project (any role): nothing is changed. */
  add(member: {
    tenantId: string;
    projectId: string;
    userId: string;
    role: MembershipRole;
  }): Promise<boolean>;
}

export function projectMembers(appDb: AppDatabase, platformDb: PlatformDatabase): ProjectMembers {
  const repository = new ProjectRepository(appDb);
  return {
    find: (ref) => findProject(platformDb, ref),
    add: ({ tenantId, ...member }) => repository.addMember({ tenantId }, member),
  };
}

/**
 * What other modules of a project (`catalog`, task 1.5) need from `projects`. Access rules stay with
 * the caller: this only reads.
 */
export interface ProjectLookup {
  /** Tenant of a project across tenants (sfa_platform): for a Platform admin who opens it by id. */
  tenantOf(projectId: string): Promise<string | undefined>;
  /** The project under its tenant (sfa_app); `undefined` if the tenant has no such project. */
  get(
    ctx: { tenantId: string; userId: string },
    projectId: string,
  ): Promise<ProjectRow | undefined>;
  /** Field workers of the project (RFC-0 roles), ordered by name. */
  fieldWorkers(
    ctx: { tenantId: string; userId: string },
    projectId: string,
  ): Promise<ProjectMember[]>;
  /** Field workers of the project with their emails, ordered by name (plan rule file, task 3.2). */
  fieldWorkerAccounts(
    ctx: { tenantId: string; userId: string },
    projectId: string,
  ): Promise<ProjectAccount[]>;
  /**
   * Projects of every tenant that are not archived (sfa_platform): background work over all of
   * them, such as the daily expansion of the visit plan (ADR-0039 п. 6).
   */
  liveProjects(): Promise<{ id: string; tenantId: string; timezone: string }[]>;
  /**
   * Members who make visits in the mobile app (field workers and supervisors, ADR-0002), ordered by
   * name: authors of the visits of the project (task 1.11).
   */
  mobileMembers(
    ctx: { tenantId: string; userId: string },
    projectId: string,
  ): Promise<ProjectMember[]>;
}

export function projectLookup(appDb: AppDatabase, platformDb: PlatformDatabase): ProjectLookup {
  const repository = new ProjectRepository(appDb);
  return {
    tenantOf: (projectId) => tenantIdOfProject(platformDb, projectId),
    get: (ctx, projectId) => repository.get({ ...ctx, projectId }, projectId),
    fieldWorkers: (ctx, projectId) => repository.fieldWorkers({ ...ctx, projectId }, projectId),
    fieldWorkerAccounts: (ctx, projectId) =>
      repository.fieldWorkerAccounts({ ...ctx, projectId }, projectId),
    liveProjects: () => liveProjects(platformDb),
    mobileMembers: (ctx, projectId) =>
      repository.members({ ...ctx, projectId }, projectId, APP_ROLES.mobile),
  };
}

export interface ProjectsOptions {
  /** sfa_app pool: everything inside one tenant. */
  appDb: AppDatabase;
  /** sfa_platform pool (the one `auth` opens): list and create tenants, tenant of a project. */
  platformDb: PlatformDatabase;
  auth: Auth;
  /** Access rules; tests replace them to check RLS alone (S0-P3). */
  access?: ProjectAccess | undefined;
  /** The catalog's reader of import files, for the users file (ADR-0052). */
  files: ImportFiles;
}

export interface Projects {
  /**
   * `/tenants`, `/tenants/{tenantId}/projects`, `/projects/{projectId}`,
   * `/projects/{projectId}/settings`, `/projects/{projectId}/users…` under the admin prefix.
   */
  adminRoutes: FastifyPluginAsyncZod;
  /**
   * The tenant and the user's role in a project they may see in the admin app; `undefined` —
   * answer 404. For admin routes of other modules under `/projects/{projectId}/…`.
   */
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
}

export function createProjects(options: ProjectsOptions): Projects {
  const service = new ProjectsService({
    appDb: options.appDb,
    platformDb: options.platformDb,
    access: options.access ?? projectAccess,
  });
  const users = new UsersService({
    appDb: options.appDb,
    accounts: options.auth.accounts,
    adminScope: (user, projectId) => service.adminScope(user, projectId),
  });
  const projectRoutes = adminRoutes(service, options.auth);
  const importer = new UsersImport({ users, files: options.files });
  const userRoutes = usersRoutes(users, importer, options.files, options.auth);
  return {
    adminRoutes: async (app, opts) => {
      await projectRoutes(app, opts);
      await userRoutes(app, opts);
    },
    adminScope: (user, projectId) => service.adminScope(user, projectId),
  };
}
