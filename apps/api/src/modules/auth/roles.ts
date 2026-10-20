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
  /**
   * Set for a deactivated user within the upload window (ADR-0037): the token is accepted only by
   * outbox routes, and not after this time.
   */
  uploadUntil?: Date | undefined;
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

/** Context of a mobile request in its project: the ids the RLS policies of project data need. */
export interface MobileContext {
  tenantId: string;
  projectId: string;
  userId: string;
}

/**
 * Context of a mobile request (`visits`, `sync`): the project only if it is the user's own mobile
 * project and the token is a mobile one; `undefined` — answer 403 (RFC-1: «no access»).
 */
export function mobileContext(user: CurrentUser, projectId: string): MobileContext | undefined {
  const membership = user.memberships.find(
    (m) => m.projectId === projectId && APP_ROLES.mobile.includes(m.role),
  );
  return membership && user.app === "mobile"
    ? { tenantId: membership.tenantId, projectId, userId: user.id }
    : undefined;
}
