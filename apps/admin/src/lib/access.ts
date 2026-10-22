// Who sees what in the admin (RFC-0 «Роли MVP», ADR-0002). The API decides access; these rules
// only pick screens and buttons, so a user never lands on a page the API will refuse.
import type { SessionUser } from "./session";

export type Role = SessionUser["memberships"][number]["role"];

/** Membership roles that work in the admin app; a field worker works only in the mobile app. */
export const ADMIN_ROLES: readonly Role[] = ["project_admin", "observer", "supervisor"];

/** What a route requires of the user. */
export type Area = "guest" | "signed_in" | "platform_admin";

export const PATHS = {
  login: "/login",
  tenants: "/tenants",
  projects: "/projects",
} as const;

/** First screen after sign-in: clients for a Platform admin, own projects for everyone else. */
export function homePath(user: SessionUser): string {
  return user.is_platform_admin ? PATHS.tenants : PATHS.projects;
}

/** Where to send the user instead of a route of `area`; `undefined` — the route is theirs. */
export function redirectFor(area: Area, user: SessionUser | undefined): string | undefined {
  switch (area) {
    case "guest":
      return user ? homePath(user) : undefined;
    case "signed_in":
      return user ? undefined : PATHS.login;
    case "platform_admin":
      if (!user) return PATHS.login;
      return user.is_platform_admin ? undefined : homePath(user);
  }
}

export interface OwnProject {
  projectId: string;
  tenantId: string;
  roles: Role[];
}

/** Projects the user works in through the admin app: one entry per project, with its roles. */
export function ownProjects(user: SessionUser): OwnProject[] {
  const byProject = new Map<string, OwnProject>();
  for (const m of user.memberships) {
    if (!ADMIN_ROLES.includes(m.role)) continue;
    const entry = byProject.get(m.project_id);
    if (entry) entry.roles.push(m.role);
    else
      byProject.set(m.project_id, {
        projectId: m.project_id,
        tenantId: m.tenant_id,
        roles: [m.role],
      });
  }
  return [...byProject.values()];
}

export const ROLE_LABELS: Record<Role, string> = {
  project_admin: "Project admin",
  observer: "Observer",
  supervisor: "Supervisor",
  field_worker: "Field worker",
};

/** Who publishes a visit template (task 1.4): Platform admin and Project admin of the project. */
export function canPublishConfig(user: SessionUser, projectId: string): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some((m) => m.project_id === projectId && m.role === "project_admin")
  );
}

/**
 * Who sees the visits and the refused uploads of a project (tasks 1.11, 4.5): Platform admin and its
 * Project admin — all of them, a supervisor — those of their subtree (the API narrows them). The
 * observer gets them with reporting (slice 5); the API refuses until then.
 */
export function canViewVisits(user: SessionUser, projectId: string): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some(
      (m) => m.project_id === projectId && (m.role === "project_admin" || m.role === "supervisor"),
    )
  );
}

/**
 * Who keeps the visit plan of a project (task 3.2, ADR-0039 п. 7): Platform admin and its Project
 * admin, as outlets (a rule assigns its outlet).
 */
export function canManagePlan(user: SessionUser, projectId: string): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some((m) => m.project_id === projectId && m.role === "project_admin")
  );
}

/**
 * Who manages the users of a project (task 4.4, ADR-0051 п. 2): Platform admin and its Project
 * admin; a supervisor and an observer get 403 from the API.
 */
export function canManageUsers(user: SessionUser, projectId: string): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some((m) => m.project_id === projectId && m.role === "project_admin")
  );
}

/**
 * Who opens the reports of a project (task 5.7, ADR-0066 п. 4): Platform admin and its Project
 * admin — the whole project, a supervisor — their team (the API narrows the rows). The observer
 * gets them with task 5.11; the API refuses until then.
 */
export const canViewReports = canViewVisits;

/**
 * Who chooses the questions of the standard reports (settings «Reports», ADR-0066 п. 4): Platform
 * admin and its Project admin, as the other project settings.
 */
export function canManageReportSettings(user: SessionUser, projectId: string): boolean {
  return canManagePlan(user, projectId);
}
