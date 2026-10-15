export const TEMPLATE_DB = "sfa_template";
/** Test-only password of sfa_app / sfa_platform in the throwaway container. */
export const ROLE_PASSWORD = "test-only-role-password";

export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}
