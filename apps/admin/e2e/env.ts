// Addresses and accounts of the e2e run. All values are test-only, for a throwaway container.

export const API_PORT = Number(process.env.E2E_API_PORT ?? 3100);
export const ADMIN_PORT = 4173;
export const API_URL = `http://localhost:${API_PORT}`;
export const ADMIN_URL = `http://localhost:${ADMIN_PORT}`;

/** Password of every seeded account. */
export const PASSWORD = "e2e-only-password";

export const USERS = {
  platformAdmin: "admin@e2e.test",
  /** Project admin of «Acme Retail». */
  projectAdmin: "pa@e2e.test",
  /** Observer of «Acme Retail». */
  observer: "observer@e2e.test",
  /** Supervisor of «Acme Audit». */
  supervisor: "sup@e2e.test",
  /** Field worker of «Acme Retail»: mobile only. */
  fieldWorker: "field@e2e.test",
} as const;
