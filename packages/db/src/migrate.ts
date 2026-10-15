import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

/** Migrations of this package (SQL + drizzle-kit journal). */
export const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));

/**
 * Applies pending migrations. `ownerUrl` must connect as the schema owner, never as
 * `sfa_app` / `sfa_platform`.
 */
export async function runMigrations(ownerUrl: string, folder = migrationsFolder): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder: folder });
  } finally {
    await client.end();
  }
}

export interface RolePasswords {
  sfa_app?: string | undefined;
  sfa_platform?: string | undefined;
}

/**
 * Enables LOGIN for the application roles and sets their passwords from environment secrets.
 * Roles without a password stay NOLOGIN. Passwords are never logged.
 */
export async function setRolePasswords(ownerUrl: string, passwords: RolePasswords): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    for (const role of ["sfa_app", "sfa_platform"] as const) {
      const password = passwords[role];
      if (!password) continue;
      // ALTER ROLE takes no bind parameters; the literal is escaped by the driver.
      await client.query(
        `ALTER ROLE ${role} WITH LOGIN PASSWORD ${client.escapeLiteral(password)}`,
      );
    }
  } finally {
    await client.end();
  }
}

/** Runs a SQL file (several statements) as the owner. */
export async function runSqlFile(ownerUrl: string, file: string): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(readFileSync(file, "utf8"));
  } finally {
    await client.end();
  }
}

interface JournalEntry {
  tag: string;
  when: number;
}

export function readJournal(folder: string): JournalEntry[] {
  const journal = JSON.parse(readFileSync(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: JournalEntry[];
  };
  return journal.entries;
}
