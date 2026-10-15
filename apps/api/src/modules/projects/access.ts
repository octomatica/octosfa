// Who may do what with tenants and projects (task 0.10, RFC-0 «Роли MVP», ADR-0001).
// The first line of defence; RLS under sfa_app is the second one between tenants.
import type { CurrentUser, MembershipRole } from "../auth/index.ts";

/** Membership roles that see a project in the admin app. A field worker uses the mobile app only. */
export const ADMIN_PROJECT_ROLES: readonly MembershipRole[] = [
  "project_admin",
  "observer",
  "supervisor",
];

/** Projects of a tenant the user may see: every project, or only these ids. */
export type ProjectFilter = { all: true } | { all: false; ids: string[] };

/**
 * Rules of the `projects` service. An interface so that tests can swap it for one that lets
 * everything through and prove that RLS alone still hides other tenants (S0-P3).
 */
export interface ProjectAccess {
  /** List and create tenants, create projects: Platform admin only. */
  canManageTenants(user: CurrentUser): boolean;
  /** Projects of `tenantId` visible to the user; `undefined` — the tenant is not visible at all. */
  projectsOf(user: CurrentUser, tenantId: string): ProjectFilter | undefined;
  /**
   * Tenant to read project `projectId` under, for a user who is not Platform admin;
   * `undefined` — the project is not visible to the user.
   */
  tenantOfProject(user: CurrentUser, projectId: string): string | undefined;
}

const adminMemberships = (user: CurrentUser) =>
  user.memberships.filter((m) => ADMIN_PROJECT_ROLES.includes(m.role));

export const projectAccess: ProjectAccess = {
  canManageTenants: (user) => user.isPlatformAdmin,

  projectsOf(user, tenantId) {
    if (user.isPlatformAdmin) return { all: true };
    const ids = adminMemberships(user)
      .filter((m) => m.tenantId === tenantId)
      .map((m) => m.projectId);
    return ids.length > 0 ? { all: false, ids } : undefined;
  },

  tenantOfProject(user, projectId) {
    return adminMemberships(user).find((m) => m.projectId === projectId)?.tenantId;
  },
};
