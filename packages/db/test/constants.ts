export const TEMPLATE_DB = "sfa_template";
/** Test-only password of sfa_app / sfa_platform in the throwaway container. */
export const ROLE_PASSWORD = "test-only-role-password";

/**
 * Schema owner as in production (ADR-0007): NOSUPERUSER, BYPASSRLS, CREATEROLE. The container
 * superuser only creates this role and the databases; everything else runs as the owner.
 */
export const OWNER_ROLE = "sfa_owner";
export const OWNER_PASSWORD = "test-only-owner-password";
export const CREATE_OWNER_SQL = `CREATE ROLE ${OWNER_ROLE} LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '${OWNER_PASSWORD}'`;

export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

export function asUser(url: string, user: string, password: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  return u.toString();
}

export function asOwner(url: string): string {
  return asUser(url, OWNER_ROLE, OWNER_PASSWORD);
}
