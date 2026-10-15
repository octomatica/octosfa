// Databases for integration tests: a fresh copy of the migrated template per call.
import { randomBytes } from "node:crypto";
import pg from "pg";
import { inject } from "vitest";

export const TEMPLATE_DB = "sfa_template";
/** Test-only passwords in the throwaway container. */
export const ROLE_PASSWORD = "test-only-role-password";
export const OWNER_ROLE = "sfa_owner";
const OWNER_PASSWORD = "test-only-owner-password";
/** Schema owner as in production (ADR-0007): NOSUPERUSER, BYPASSRLS, CREATEROLE. */
export const CREATE_OWNER_SQL = `CREATE ROLE ${OWNER_ROLE} LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '${OWNER_PASSWORD}'`;

export function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

function asUser(url: string, user: string, password: string): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  return u.toString();
}

export const asOwner = (url: string) => asUser(url, OWNER_ROLE, OWNER_PASSWORD);

export interface TestDatabase {
  ownerUrl: string;
  appUrl: string;
  platformUrl: string;
}

export async function migratedDatabase(): Promise<TestDatabase> {
  const name = `t_${randomBytes(6).toString("hex")}`;
  await query(
    inject("pgUrl"),
    `CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB} OWNER ${OWNER_ROLE}`,
  );
  const ownerUrl = asOwner(withDatabase(inject("pgUrl"), name));
  return {
    ownerUrl,
    appUrl: asUser(ownerUrl, "sfa_app", ROLE_PASSWORD),
    platformUrl: asUser(ownerUrl, "sfa_platform", ROLE_PASSWORD),
  };
}

/** One query on its own connection (owner URL in tests). */
export async function query<R extends pg.QueryResultRow = pg.QueryResultRow>(
  url: string,
  text: string,
  params: unknown[] = [],
): Promise<R[]> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<R>(text, params)).rows;
  } finally {
    await client.end();
  }
}
