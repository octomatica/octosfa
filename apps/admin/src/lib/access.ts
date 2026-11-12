// Who sees what in the admin (RFC-0 «Роли MVP», ADR-0002). The API decides access; these rules
// only pick screens and buttons, so a user never lands on a page the API will refuse.
import { t } from "@/i18n";
import type { SessionUser } from "./session";

export type Role = SessionUser["memberships"][number]["role"];

/** Membership roles that work in the admin app; a field worker works only in the mobile app. */
export const ADMIN_ROLES: readonly Role[] = ["project_admin", "observer", "supervisor"];

/** What a route requires of the user. */
export type Area = "guest" | "signed_in" | "platform_admin" | "app_versions";

export const PATHS = {
  login: "/login",
  tenants: "/tenants",
  projects: "/projects",
} as const;

/**
 * First screen after sign-in: clients for a Platform admin; the home page of the project for an
 * observer with one project (S5-1, ADR-0074 п. 6); own projects for everyone else.
 */
export function homePath(user: SessionUser): string {
  const own = ownProjects(user);
  const [only] = own;
  if (!user.is_platform_admin && own.length === 1 && only?.roles.every((r) => r === "observer"))
    return `${PATHS.projects}/${only.projectId}`;
  return listPath(user);
}

/** The list of projects of «← Projects» (`/`): clients for a Platform admin, own projects else. */
export function listPath(user: SessionUser): string {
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
    case "app_versions":
      if (!user) return PATHS.login;
      return canViewAppVersions(user) ? undefined : homePath(user);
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

// Getters: the label is read in the current language each time (ADR-0094).
export const ROLE_LABELS: Record<Role, string> = {
  get project_admin() {
    return t().roles.project_admin;
  },
  get observer() {
    return t().roles.observer;
  },
  get supervisor() {
    return t().roles.supervisor;
  },
  get field_worker() {
    return t().roles.field_worker;
  },
};

/** Who publishes a visit template (task 1.4): Platform admin and Project admin of the project. */
export function canPublishConfig(user: SessionUser, projectId: string): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some((m) => m.project_id === projectId && m.role === "project_admin")
  );
}

const hasRole = (user: SessionUser, projectId: string, roles: readonly Role[]) =>
  user.memberships.some((m) => m.project_id === projectId && roles.includes(m.role));

/**
 * Who sees the visits of a project (tasks 1.11, 4.5, 5.11): Platform admin and its Project admin —
 * all of them, a supervisor — those of their subtree (the API narrows them), the client observer —
 * all of them, read only (ADR-0074 п. 1).
 */
export function canViewVisits(user: SessionUser, projectId: string): boolean {
  return user.is_platform_admin || hasRole(user, projectId, ADMIN_ROLES);
}

/**
 * Who opens «Orders» (task O.10, ADR-0136 п. 1): Platform admin, the Project admin, a supervisor
 * (their subtree) and the client observer (read only) — whether orders are on or not: the screen
 * opens by a link even while they are off, the orders accepted earlier stay readable.
 */
export function canViewOrders(user: SessionUser, projectId: string): boolean {
  return canViewVisits(user, projectId);
}

/**
 * «Orders» in the project menu (ADR-0136 п. 7, the owner, 2026-11-12): who opens them, only while
 * orders are on in the project; turned on again, the item shows the earlier orders.
 */
export function showsOrdersItem(
  user: SessionUser,
  project: { id: string; orders_enabled: boolean } | undefined,
): boolean {
  return project?.orders_enabled === true && canViewOrders(user, project.id);
}

/**
 * Who sees the agency's own work — tasks, refused uploads, the visit template (tasks 1.4, 4.5,
 * 4.9): Platform admin, the Project admin and a supervisor; not the client observer (В1).
 */
export function canViewTeamWork(user: SessionUser, projectId: string): boolean {
  return user.is_platform_admin || hasRole(user, projectId, ["project_admin", "supervisor"]);
}

/** The user is only the client observer in the project (not also its admin or supervisor). */
export function isObserver(user: SessionUser, projectId: string): boolean {
  return !canViewTeamWork(user, projectId) && hasRole(user, projectId, ["observer"]);
}

/**
 * Staff names are hidden from this user (В2, ADR-0074 п. 4–5): the observer of a project with
 * «Hide staff names from the client» on. The API already sends «Staff member»; the screen drops
 * the filters by a person.
 */
export function staffNamesHidden(
  user: SessionUser | undefined,
  project: { id: string; hide_staff_names: boolean } | undefined,
): boolean {
  return user !== undefined && project?.hide_staff_names === true && isObserver(user, project.id);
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
 * Who sees «App versions» (task 7.7, ADR-0069 п. 13, ADR-0081 п. 5): Platform admin, and whoever is
 * Project admin or observer in a project. Supervisors and field workers learn of versions on the
 * phone; the API refuses them.
 */
export function canViewAppVersions(user: SessionUser): boolean {
  return (
    user.is_platform_admin ||
    user.memberships.some((m) => m.role === "project_admin" || m.role === "observer")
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
 * Who opens the reports and the home page of a project (tasks 5.7, 5.10, 5.11): Platform admin and
 * its Project admin — the whole project, a supervisor — their team (the API narrows the rows), the
 * observer — the reports for the client (ADR-0074 п. 1).
 */
export const canViewReports = canViewVisits;

/**
 * Who sees and changes the photo retention of a project and its reminder on the home page (task 7.4,
 * В3): Platform admin and its Project admin; the observer and a supervisor get 403 from the API.
 */
export function canManagePhotoRetention(user: SessionUser, projectId: string): boolean {
  return canManagePlan(user, projectId);
}

/**
 * Who chooses the questions of the standard reports (settings «Reports», ADR-0066 п. 4): Platform
 * admin and its Project admin, as the other project settings.
 */
export function canManageReportSettings(user: SessionUser, projectId: string): boolean {
  return canManagePlan(user, projectId);
}

/**
 * Who takes part in chats in the admin (ADR-0100 п. 4, ADR-0102 п. 1): the Project admin and a
 * supervisor of the project. The observer and Platform admin do not; whether the messenger is on, the
 * API says (403 `messenger_disabled`).
 */
export function canUseChats(user: SessionUser, projectId: string): boolean {
  return hasRole(user, projectId, ["project_admin", "supervisor"]);
}

/**
 * Who opens «Day map» (task L.6, ADR-0124 п. 12, В3): the Project admin — the whole project, a
 * supervisor — their subtree, while the location log of the project is on (В6). The observer and
 * Platform admin do not; the API refuses them anyway.
 */
export function canViewDayMap(
  user: SessionUser,
  project: { id: string; location_log_enabled: boolean } | undefined,
): boolean {
  return (
    project?.location_log_enabled === true &&
    hasRole(user, project.id, ["project_admin", "supervisor"])
  );
}
