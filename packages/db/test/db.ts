// Test helpers: databases in the shared Testcontainers Postgres (see global-setup.ts).
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { inject } from "vitest";
import { runSqlFile } from "../src/migrate.ts";
import {
  asOwner,
  asUser,
  OWNER_ROLE,
  ROLE_PASSWORD,
  TEMPLATE_DB,
  withDatabase,
} from "./constants.ts";

export { withDatabase };

export const seedFile = fileURLToPath(new URL("../gate/seed.sql", import.meta.url));

/** Ids from gate/seed.sql. */
export const A = {
  tenant: "0a000000-0000-4000-8000-000000000001",
  project: "0a000000-0000-4000-8000-000000000002",
  user: "0a000000-0000-4000-8000-000000000003",
};
export const B = {
  tenant: "0b000000-0000-4000-8000-000000000001",
  project: "0b000000-0000-4000-8000-000000000002",
  user: "0b000000-0000-4000-8000-000000000003",
};
/** Platform admin without memberships. */
export const ADMIN_USER = "0c000000-0000-4000-8000-000000000003";

export function asRole(url: string, role: "sfa_app" | "sfa_platform"): string {
  return asUser(url, role, ROLE_PASSWORD);
}

/**
 * New empty database (or a copy of the migrated template) owned by sfa_owner; returns the
 * owner URL. The superuser is used only here.
 */
export async function createDatabase(template?: string): Promise<string> {
  const pgUrl = inject("pgUrl");
  const name = `t_${randomBytes(6).toString("hex")}`;
  const from = template ? ` TEMPLATE ${template}` : "";
  await ownerQuery(pgUrl, `CREATE DATABASE ${name}${from} OWNER ${OWNER_ROLE}`);
  return asOwner(withDatabase(pgUrl, name));
}

export interface TestDatabase {
  ownerUrl: string;
  appUrl: string;
  platformUrl: string;
}

/** Migrated database, seeded with gate/seed.sql unless `seed: false`. */
export async function migratedDatabase({ seed = true } = {}): Promise<TestDatabase> {
  const ownerUrl = await createDatabase(TEMPLATE_DB);
  if (seed) await runSqlFile(ownerUrl, seedFile);
  return {
    ownerUrl,
    appUrl: asRole(ownerUrl, "sfa_app"),
    platformUrl: asRole(ownerUrl, "sfa_platform"),
  };
}

/** Runs a query on `url` (owner URL in tests, superuser URL only in createDatabase). */
export async function ownerQuery<R extends pg.QueryResultRow = pg.QueryResultRow>(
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

/** SQLSTATE of a driver error, also when wrapped by drizzle (`cause`). */
export function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  while (e instanceof Error) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string") return code;
    e = e.cause;
  }
  return undefined;
}

/** Resolves to the SQLSTATE the promise was rejected with; fails if it resolves. */
export async function rejectionCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (err) {
    return pgCode(err) ?? `no code: ${String(err)}`;
  }
  throw new Error("expected the query to be rejected");
}

/** Tables of the public schema with their RLS flags. */
export async function publicTables(ownerUrl: string) {
  return ownerQuery<{
    name: string;
    rls: boolean;
    force: boolean;
    tenantKey: string | null;
    hasProjectId: boolean;
  }>(
    ownerUrl,
    `SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
            CASE WHEN c.relname = 'tenant' THEN 'id'
                 WHEN EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid
                              AND a.attname = 'tenant_id' AND NOT a.attisdropped) THEN 'tenant_id'
            END AS "tenantKey",
            EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid
                    AND a.attname = 'project_id' AND NOT a.attisdropped) AS "hasProjectId"
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
      ORDER BY c.relname`,
  );
}
