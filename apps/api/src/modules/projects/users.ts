// Users of a project for the admin app (task 4.2, RFC-0 «Тенантность и доступ», ADR-0051):
// memberships and the org structure here (sfa_app with the tenant context), accounts through the
// public `auth.accounts` (sfa_platform). Results are plain values; users-routes.ts turns them into
// HTTP responses. Who may: Platform admin and the Project admin of the project.
import type { AppDatabase, Transaction } from "@sfa/db";
import {
  type AccountAccess,
  type AccountSummary,
  APP_ROLES,
  type CurrentUser,
  type MembershipRole,
  membershipConflict,
  type SecurityLog,
  type UserDevice,
} from "../auth/index.ts";
import {
  deleteMember,
  getMember,
  insertMember,
  listMembers,
  type MemberFilter,
  type MemberRow,
  moveReports,
  supervisorsOf,
  updateMember,
} from "./members.ts";
import { closesCycle, lockOrg } from "./org.ts";
import type { AdminProjectScope, AdminRole } from "./service.ts";

export type { MemberFilter, MemberRow };

/** Who manages the users of a project (RFC-0: Project admin — «пользователи своего проекта»). */
const USER_MANAGERS: readonly AdminRole[] = ["platform_admin", "project_admin"];

export type UserRefusal =
  /** No such project for the user, or no such member in it: one answer for both. */
  | "not_found"
  /** Supervisor and observer of the project. */
  | "forbidden"
  | "already_member"
  /**
   * The email belongs to an account of another client (or a Platform admin): only Platform admin
   * adds it, so that a Project admin does not see the name of someone else's person (ADR-0051 п. 4).
   */
  | "other_client"
  /** RFC-0: a field worker or supervisor is a member of exactly one project (ADR-0051 п. 4). */
  | "other_project"
  /** The supervisor is not a supervisor of this project. */
  | "supervisor_unknown"
  /** Only a field worker or supervisor reports to a supervisor. */
  | "supervisor_not_allowed"
  /** «Может создавать заказы» is a flag of a field worker only (ADR-0134). */
  | "can_order_not_allowed"
  | "cycle"
  /** The account is also in other projects: only Platform admin changes it (ADR-0051 п. 8). */
  | "shared_account"
  /** Own role, deactivation, removal (ADR-0051 п. 6). */
  | "self"
  /** A field worker or supervisor is deactivated, not removed (ADR-0051 п. 10). */
  | "mobile_member"
  | "device_not_found";

export type UserResult<T> = { ok: true; value: T } | { ok: false; reason: UserRefusal };

export interface CreatedUser {
  member: MemberRow;
  /** Generated, shown once; `null` for an existing account, which keeps its password. */
  password: string | null;
  existing: boolean;
}

export interface UpdatedUser {
  member: MemberRow;
  /** Direct reports moved to the supervisor's own supervisor when the supervisor's role changed. */
  movedReports: string[];
}

export interface UserChange {
  name?: string | undefined;
  role?: MembershipRole | undefined;
  /** Left out — kept; `null` — no supervisor. */
  supervisorId?: string | null | undefined;
  /** Left out — kept, or off when the role stops being a field worker (ADR-0134). */
  canOrder?: boolean | undefined;
}

export interface UsersServiceDeps {
  appDb: AppDatabase;
  accounts: AccountAccess;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
}

type Ctx = { tenantId: string; projectId: string; userId: string };

const refuse = (reason: UserRefusal) => ({ ok: false, reason }) as const;
const isMobile = (role: MembershipRole) => APP_ROLES.mobile.includes(role);
/** Only a field worker creates orders (ADR-0127 п. 3): the flag of other roles is off. */
const ordersRole = (role: MembershipRole) => role === "field_worker";

export class UsersService {
  private readonly deps: UsersServiceDeps;

  constructor(deps: UsersServiceDeps) {
    this.deps = deps;
  }

  async list(
    user: CurrentUser,
    projectId: string,
    filter: MemberFilter,
  ): Promise<UserResult<MemberRow[]>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    const rows = await this.deps.appDb.withContext(scope.value, (tx) =>
      listMembers(tx, projectId, filter),
    );
    return { ok: true, value: rows };
  }

  async get(user: CurrentUser, projectId: string, userId: string): Promise<UserResult<MemberRow>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    const member = await this.member(scope.value, userId);
    return member ? { ok: true, value: member } : refuse("not_found");
  }

  /**
   * Adds a user to the project (ADR-0051 п. 4): a new account gets a generated password; an
   * existing one keeps its name and password, and only the membership is added.
   */
  async create(
    user: CurrentUser,
    projectId: string,
    values: {
      email: string;
      name: string;
      role: MembershipRole;
      supervisorId: string | null;
      canOrder?: boolean | undefined;
    },
    log?: SecurityLog,
  ): Promise<UserResult<CreatedUser>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    const ctx = scope.value;
    // ADR-0085 п. 1: the account is looked up and created through sfa_platform before any project
    // transaction; a Platform admin's request opens the project context first, so the access log
    // has its row (or the request fails) before anything of the client is read or written.
    if (scope.role === "platform_admin") await this.deps.appDb.withContext(ctx, async () => {});
    if (values.supervisorId && !isMobile(values.role)) return refuse("supervisor_not_allowed");
    if (values.canOrder && !ordersRole(values.role)) return refuse("can_order_not_allowed");
    if (values.supervisorId && !(await this.isSupervisor(ctx, values.supervisorId))) {
      return refuse("supervisor_unknown");
    }

    let account = await this.deps.accounts.byEmail(values.email);
    let accountId: string | undefined;
    let password: string | null = null;
    if (!account) {
      const created = await this.deps.accounts.create(
        { email: values.email, name: values.name },
        log,
      );
      if (created.created) {
        accountId = created.id;
        password = created.password;
      } else {
        account = created.existing;
      }
    }
    let orphan = false;
    if (account) {
      // ADR-0051 п. 4: a Project admin does not see the name of a person of another client.
      if (scope.role !== "platform_admin" && !ofTenant(account, ctx.tenantId)) {
        return refuse("other_client");
      }
      const refusal = joinRefusal(account, projectId, values.role);
      if (refusal) return refuse(refusal);
      accountId = account.id;
      // An account without memberships has no access anywhere and nobody knows its password.
      orphan = account.memberships.length === 0 && !account.isPlatformAdmin;
    }
    if (!accountId) throw new Error("no account after creation");
    const userId = accountId;

    const added = await this.write(ctx, async (tx) => {
      await lockOrg(tx, projectId);
      return insertMember(tx, {
        tenantId: ctx.tenantId,
        projectId,
        userId,
        role: values.role,
        supervisorId: values.supervisorId,
        canOrder: values.canOrder ?? false,
      });
    });
    if (!added.ok) return added;
    if (!added.value) return refuse("already_member");
    // After the membership: a refused insert leaves the old password as it was.
    if (orphan) password = (await this.deps.accounts.resetPassword(userId, log)) ?? null;
    log?.info(
      { event: "projects.member_added", project_id: projectId, user_id: userId, by: user.id },
      "member added",
    );
    const member = await this.member(ctx, userId);
    if (!member) throw new Error("added member disappeared");
    // `existing` — the account keeps its password («пользователь уже существует, пароль прежний»).
    return { ok: true, value: { member, password, existing: password === null } };
  }

  /**
   * Changes the name, role or supervisor (ADR-0051 п. 5, 6). A changed role revokes the user's
   * sessions; a supervisor who stops being one hands the direct reports to their own supervisor.
   */
  async update(
    user: CurrentUser,
    projectId: string,
    userId: string,
    change: UserChange,
    log?: SecurityLog,
  ): Promise<UserResult<UpdatedUser>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    const ctx = scope.value;
    const current = await this.member(ctx, userId);
    if (!current) return refuse("not_found");
    const roleChanged = change.role !== undefined && change.role !== current.role;
    const renamed = change.name !== undefined && change.name !== current.name;
    if (roleChanged && userId === user.id) return refuse("self");
    if (roleChanged || renamed) {
      const account = await this.deps.accounts.byId(userId);
      if (!account) return refuse("not_found");
      if (renamed && !this.owns(ctx, scope.role, account)) return refuse("shared_account");
      if (roleChanged) {
        const others = account.memberships.filter((m) => m.projectId !== projectId);
        if (membershipConflict(others, projectId, change.role as MembershipRole)) {
          return refuse("other_project");
        }
      }
    }

    const written = await this.write(ctx, async (tx): Promise<UserResult<string[]>> => {
      await lockOrg(tx, projectId);
      const member = await getMember(tx, projectId, userId, { lock: true });
      if (!member) return refuse("not_found");
      const role = change.role ?? member.role;
      if (change.supervisorId && !isMobile(role)) return refuse("supervisor_not_allowed");
      if (change.canOrder && !ordersRole(role)) return refuse("can_order_not_allowed");
      const canOrder = ordersRole(role) && (change.canOrder ?? member.canOrder);
      const supervisorId = !isMobile(role)
        ? null
        : change.supervisorId === undefined
          ? member.supervisorId
          : change.supervisorId;
      const leavesSupervisor = member.role === "supervisor" && role !== "supervisor";
      const supervisors = await supervisorsOf(tx, projectId);
      if (leavesSupervisor) {
        for (const [id, sup] of supervisors) {
          if (sup === userId) supervisors.set(id, member.supervisorId);
        }
      }
      if (supervisorId && supervisorId !== member.supervisorId) {
        if (supervisorId === userId || closesCycle(supervisors, userId, supervisorId)) {
          return refuse("cycle");
        }
        const target = await getMember(tx, projectId, supervisorId);
        if (target?.role !== "supervisor") return refuse("supervisor_unknown");
      }
      const moved = leavesSupervisor
        ? await moveReports(tx, projectId, userId, member.supervisorId)
        : [];
      if (
        role !== member.role ||
        supervisorId !== member.supervisorId ||
        canOrder !== member.canOrder
      ) {
        await updateMember(tx, projectId, userId, { role, supervisorId, canOrder });
      }
      return { ok: true, value: moved };
    });
    if (!written.ok) return written;
    if (!written.value.ok) return written.value;
    const moved = written.value.value;

    if (renamed) await this.deps.accounts.rename(userId, change.name as string, log);
    if (
      roleChanged ||
      moved.length > 0 ||
      change.supervisorId !== undefined ||
      change.canOrder !== undefined
    ) {
      log?.info(
        {
          event: "projects.member_changed",
          project_id: projectId,
          user_id: userId,
          by: user.id,
          role_changed: roleChanged,
          can_order: change.canOrder,
          moved_reports: moved,
        },
        "member changed",
      );
    }
    // ADR-0051 п. 6: after the membership is committed; a failure here heals at the next refresh.
    if (roleChanged) await this.deps.accounts.revokeAllSessions(userId, "role_changed", log);
    const member = await this.member(ctx, userId);
    if (!member) return refuse("not_found");
    return { ok: true, value: { member, movedReports: moved } };
  }

  /** A new generated password, shown once; every session of the user ends (ADR-0051 п. 3). */
  async resetPassword(
    user: CurrentUser,
    projectId: string,
    userId: string,
    log?: SecurityLog,
  ): Promise<UserResult<string>> {
    const owned = await this.ownedAccount(user, projectId, userId);
    if (!owned.ok) return owned;
    const password = await this.deps.accounts.resetPassword(userId, log);
    return password ? { ok: true, value: password } : refuse("not_found");
  }

  /** ADR-0038 deactivation from the user screens; the user themselves — 409. */
  async deactivate(
    user: CurrentUser,
    projectId: string,
    userId: string,
    log?: SecurityLog,
  ): Promise<UserResult<MemberRow>> {
    if (userId === user.id) {
      const scope = await this.scope(user, projectId);
      return scope.ok ? refuse("self") : scope;
    }
    const owned = await this.ownedAccount(user, projectId, userId);
    if (!owned.ok) return owned;
    await this.deps.accounts.deactivate(userId, log);
    return this.get(user, projectId, userId);
  }

  async reactivate(
    user: CurrentUser,
    projectId: string,
    userId: string,
    log?: SecurityLog,
  ): Promise<UserResult<MemberRow>> {
    const owned = await this.ownedAccount(user, projectId, userId);
    if (!owned.ok) return owned;
    await this.deps.accounts.reactivate(userId, log);
    return this.get(user, projectId, userId);
  }

  /** Devices of a member, most recent sign-in first; shown for any member (ADR-0051 п. 8). */
  async devices(
    user: CurrentUser,
    projectId: string,
    userId: string,
  ): Promise<UserResult<UserDevice[]>> {
    const member = await this.get(user, projectId, userId);
    if (!member.ok) return member;
    return { ok: true, value: await this.deps.accounts.devices(userId) };
  }

  /** ADR-0038 revocation of one device of a member. */
  async revokeDevice(
    user: CurrentUser,
    projectId: string,
    userId: string,
    deviceId: string,
    log?: SecurityLog,
  ): Promise<UserResult<UserDevice>> {
    const owned = await this.ownedAccount(user, projectId, userId);
    if (!owned.ok) return owned;
    const result = await this.deps.accounts.revokeDevice(userId, deviceId, log);
    if (!result.found) return refuse("device_not_found");
    const device = (await this.deps.accounts.devices(userId)).find((d) => d.id === deviceId);
    return device ? { ok: true, value: device } : refuse("device_not_found");
  }

  /**
   * Removes the membership of a Project admin or observer (ADR-0051 п. 10) and ends their sessions.
   * A field worker or supervisor is deactivated instead.
   */
  async remove(
    user: CurrentUser,
    projectId: string,
    userId: string,
    log?: SecurityLog,
  ): Promise<UserResult<null>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    const ctx = scope.value;
    const member = await this.member(ctx, userId);
    if (!member) return refuse("not_found");
    if (userId === user.id) return refuse("self");
    if (isMobile(member.role)) return refuse("mobile_member");
    const removed = await this.deps.appDb.withContext(ctx, async (tx) => {
      const locked = await getMember(tx, projectId, userId, { lock: true });
      if (!locked || isMobile(locked.role)) return false;
      await deleteMember(tx, projectId, userId);
      return true;
    });
    if (!removed) return refuse("not_found");
    log?.info(
      { event: "projects.member_removed", project_id: projectId, user_id: userId, by: user.id },
      "member removed",
    );
    await this.deps.accounts.revokeAllSessions(userId, "membership_removed", log);
    return { ok: true, value: null };
  }

  /** Context of a project whose users the user manages: 404 not visible, 403 other roles. */
  private async scope(
    user: CurrentUser,
    projectId: string,
  ): Promise<{ ok: true; value: Ctx; role: AdminRole } | { ok: false; reason: UserRefusal }> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return refuse("not_found");
    if (!USER_MANAGERS.includes(scope.role)) return refuse("forbidden");
    return {
      ok: true,
      value: { tenantId: scope.tenantId, projectId, userId: user.id },
      role: scope.role,
    };
  }

  private member(ctx: Ctx, userId: string): Promise<MemberRow | undefined> {
    return this.deps.appDb.withContext(ctx, (tx) => getMember(tx, ctx.projectId, userId));
  }

  private isSupervisor(ctx: Ctx, userId: string): Promise<boolean> {
    return this.member(ctx, userId).then((m) => m?.role === "supervisor");
  }

  /**
   * ADR-0051 п. 8: a change of the account itself reaches every project of the user, so a Project
   * admin makes it only for an account that is in this project alone; Platform admin always.
   */
  private owns(ctx: Ctx, role: AdminRole, account: AccountSummary): boolean {
    if (role === "platform_admin") return true;
    if (account.isPlatformAdmin) return false;
    return account.memberships.every((m) => m.projectId === ctx.projectId);
  }

  /** A member of the project whose account the user may change (ADR-0051 п. 8). */
  private async ownedAccount(
    user: CurrentUser,
    projectId: string,
    userId: string,
  ): Promise<UserResult<AccountSummary>> {
    const scope = await this.scope(user, projectId);
    if (!scope.ok) return scope;
    if (!(await this.member(scope.value, userId))) return refuse("not_found");
    const account = await this.deps.accounts.byId(userId);
    if (!account) return refuse("not_found");
    if (!this.owns(scope.value, scope.role, account)) return refuse("shared_account");
    return { ok: true, value: account };
  }

  /**
   * A write of the org structure; a key violation means a supervisor changed meanwhile (the
   * schema's own guard, ADR-0050 п. 2) and is answered as an unknown supervisor.
   */
  private async write<T>(ctx: Ctx, fn: (tx: Transaction) => Promise<T>): Promise<UserResult<T>> {
    try {
      return { ok: true, value: await this.deps.appDb.withContext(ctx, fn) };
    } catch (err) {
      if (isViolation(err, "23503") || isViolation(err, "23514")) {
        return refuse("supervisor_unknown");
      }
      throw err;
    }
  }
}

/**
 * Whether the account belongs to this tenant only: every membership in it, and not a Platform admin.
 * An account without memberships belongs to nobody yet.
 */
function ofTenant(account: AccountSummary, tenantId: string): boolean {
  return !account.isPlatformAdmin && account.memberships.every((m) => m.tenantId === tenantId);
}

/** Why an existing account cannot join the project with `role` (ADR-0051 п. 4); `undefined` — it can. */
function joinRefusal(
  account: AccountSummary,
  projectId: string,
  role: MembershipRole,
): UserRefusal | undefined {
  if (account.memberships.some((m) => m.projectId === projectId)) return "already_member";
  return membershipConflict(account.memberships, projectId, role) ? "other_project" : undefined;
}

/** Postgres error `code` (drizzle wraps driver errors in `cause`). */
function isViolation(err: unknown, code: string): boolean {
  for (let e = err; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === code) return true;
  }
  return false;
}
