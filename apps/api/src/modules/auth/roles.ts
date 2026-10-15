// Roles and the apps they may sign in to (ADR-0002, RFC-0 «Роли MVP»).

export type App = "mobile" | "admin";
export type MembershipRole = "project_admin" | "observer" | "supervisor" | "field_worker";

export interface Membership {
  tenantId: string;
  projectId: string;
  role: MembershipRole;
}

/** The signed-in user, as other modules see it (from the access token). */
export interface CurrentUser {
  id: string;
  /** Session the access token was issued for. */
  sessionId: string;
  app: App;
  isPlatformAdmin: boolean;
  memberships: Membership[];
}

/** Which membership roles may sign in to which app. Platform admin is admin-only. */
export const APP_ROLES: Record<App, readonly MembershipRole[]> = {
  mobile: ["field_worker", "supervisor"],
  admin: ["project_admin", "observer", "supervisor"],
};

export function canSignIn(
  app: App,
  user: { isPlatformAdmin: boolean; memberships: readonly Pick<Membership, "role">[] },
): boolean {
  if (app === "admin" && user.isPlatformAdmin) return true;
  return user.memberships.some((m) => APP_ROLES[app].includes(m.role));
}

/**
 * The project of a mobile user. RFC-0: a field worker or supervisor is a member of exactly one
 * project; anything else is a data error and the sign-in is refused.
 */
export function mobileProject<M extends Membership>(memberships: readonly M[]): M | undefined {
  const mobile = memberships.filter((m) => APP_ROLES.mobile.includes(m.role));
  return mobile.length === 1 ? mobile[0] : undefined;
}
