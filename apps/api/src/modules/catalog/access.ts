// Who may work with the outlets of a project (task 1.5, RFC-0 «Роли MVP»): Platform admin and the
// Project admin of the project configure it. The first line of defence; RLS under sfa_app with
// the tenant and project of the request is the second one.
import type { CurrentUser } from "../auth/index.ts";
import { ADMIN_PROJECT_ROLES } from "../projects/index.ts";

/**
 * - `{ tenantId }` — the user configures the project; read and write under this tenant.
 * - `"platform"` — Platform admin: the tenant is looked up by the project id.
 * - `"forbidden"` — the user sees the project in the admin (observer, supervisor) but may not
 *   configure it.
 * - `undefined` — the project is not visible to the user at all.
 */
export type CatalogAccessDecision = { tenantId: string } | "platform" | "forbidden" | undefined;

/** An interface so that tests can swap it for one that lets everything through (RLS alone). */
export interface CatalogAccess {
  configure(user: CurrentUser, projectId: string): CatalogAccessDecision;
}

export const catalogAccess: CatalogAccess = {
  configure(user, projectId) {
    if (user.isPlatformAdmin) return "platform";
    const own = user.memberships.filter(
      (m) => m.projectId === projectId && ADMIN_PROJECT_ROLES.includes(m.role),
    );
    const admin = own.find((m) => m.role === "project_admin");
    if (admin) return { tenantId: admin.tenantId };
    return own.length > 0 ? "forbidden" : undefined;
  },
};
