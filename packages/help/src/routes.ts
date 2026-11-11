// The screens of the admin and who they are open to (`apps/admin/src/lib/access.ts`, the links of
// `projects-table.tsx`). The coverage test of the admin checks this table against its router
// (ADR-0084 п. 5); the assistant shows a button to a screen only to the roles it is open to
// (ADR-0122 п. 5).
import type { HelpRole } from "./article.ts";

const ALL: readonly HelpRole[] = ["platform_admin", "project_admin", "supervisor", "observer"];
const PROJECT_TEAM: readonly HelpRole[] = ["platform_admin", "project_admin", "supervisor"];
const PROJECT_SETUP: readonly HelpRole[] = ["platform_admin", "project_admin"];

/** Who each route of the admin is open to. Not screens: {@link NOT_SCREENS}. */
export const ROUTE_ROLES: Readonly<Record<string, readonly HelpRole[]>> = {
  "/tenants": ["platform_admin"],
  "/tenants/$tenantId": ["platform_admin"],
  "/access-log": ["platform_admin"],
  "/app-versions": ["platform_admin", "project_admin", "observer"],
  "/projects": ["project_admin", "supervisor", "observer"],
  "/projects/$projectId": ALL,
  "/projects/$projectId/outlets": PROJECT_SETUP,
  "/projects/$projectId/outlets/new": PROJECT_SETUP,
  "/projects/$projectId/outlets/$outletId": PROJECT_SETUP,
  "/projects/$projectId/products": PROJECT_SETUP,
  "/projects/$projectId/product-lists": PROJECT_SETUP,
  "/projects/$projectId/order-directories": PROJECT_SETUP,
  "/projects/$projectId/settings": PROJECT_SETUP,
  "/projects/$projectId/plan": PROJECT_SETUP,
  "/projects/$projectId/users": PROJECT_SETUP,
  "/projects/$projectId/users/$userId": PROJECT_SETUP,
  "/projects/$projectId/tasks": PROJECT_TEAM,
  "/projects/$projectId/tasks/new": PROJECT_TEAM,
  "/projects/$projectId/tasks/$taskId": PROJECT_TEAM,
  "/projects/$projectId/chats": ["project_admin", "supervisor"],
  "/projects/$projectId/template": PROJECT_TEAM,
  "/projects/$projectId/builder": PROJECT_SETUP,
  "/projects/$projectId/visits": ALL,
  "/projects/$projectId/visits/$visitId": ALL,
  "/projects/$projectId/orders": ALL,
  "/projects/$projectId/orders/$orderId": ALL,
  "/projects/$projectId/rejections": PROJECT_TEAM,
  "/projects/$projectId/day-map": ["project_admin", "supervisor"],
  "/projects/$projectId/reports": ALL,
  "/projects/$projectId/reports/$reportId": ALL,
};

/**
 * Routes of the router that are not screens: sign-in, `/` (the showcase of a guest, the redirect of
 * the signed in), the showcase itself (issue 398) and the help itself.
 */
export const NOT_SCREENS: readonly string[] = ["/login", "/", "/features", "/help"];

/**
 * The address of a screen for a user with these roles: its route with the parameters filled in.
 * `undefined` — the route is not a screen, is closed to every one of the roles, or needs a
 * parameter that is not given (`$outletId`: the assistant does not know which outlet).
 */
export function screenPath(
  route: string,
  roles: ReadonlySet<HelpRole>,
  params: Readonly<Record<string, string>>,
): string | undefined {
  const open = ROUTE_ROLES[route];
  if (!open?.some((role) => roles.has(role))) return undefined;
  let missing = false;
  const path = route.replace(/\$([A-Za-z]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) {
      missing = true;
      return "";
    }
    return encodeURIComponent(value);
  });
  return missing ? undefined : path;
}
