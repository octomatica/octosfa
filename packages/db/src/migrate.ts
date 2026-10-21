import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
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

/** Partitioned tables (RFC-0 «Масштаб», RFC-5 «Партиционирование»): monthly partitions by date. */
export const MONTHLY_PARTITIONED = [
  "answer",
  "photo",
  "rpt.fact_answer",
  "rpt.fact_photo",
] as const;

/**
 * Creates the monthly partitions from the month of `now` for the next `months` months (the
 * migrations create them through December 2027). Run on every deploy by `db:migrate`, so inserts
 * never fall into the default partition.
 */
export async function ensureMonthPartitions(
  ownerUrl: string,
  now: Date = new Date(),
  months = 13,
): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    const firstMonth = `${now.toISOString().slice(0, 7)}-01`;
    for (const table of MONTHLY_PARTITIONED) {
      await client.query("SELECT sfa_create_month_partitions($1::regclass, $2::date, $3)", [
        table,
        firstMonth,
        months,
      ]);
    }
  } finally {
    await client.end();
  }
}

export interface RolePasswords {
  sfa_app?: string | undefined;
  sfa_platform?: string | undefined;
}

/**
 * SCRAM-SHA-256 verifier in the format Postgres stores (RFC 5802 / 7677), computed on the client
 * so the plain password never reaches the server, its statement log or pg_stat_statements.
 * Printable ASCII only: Postgres applies SASLprep, which is the identity for such passwords.
 */
export function scramSha256Verifier(
  password: string,
  salt: Buffer = randomBytes(16),
  iterations = 4096,
): string {
  if (!/^[\x20-\x7e]+$/.test(password)) {
    throw new Error("role password must be non-empty printable ASCII");
  }
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const clientKey = createHmac("sha256", salted).update("Client Key").digest();
  const storedKey = createHash("sha256").update(clientKey).digest("base64");
  const serverKey = createHmac("sha256", salted).update("Server Key").digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey}:${serverKey}`;
}

/**
 * Enables LOGIN for the application roles and sets their passwords from environment secrets.
 * Roles without a password stay NOLOGIN. Only SCRAM verifiers are sent, never the passwords.
 */
export async function setRolePasswords(ownerUrl: string, passwords: RolePasswords): Promise<void> {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    for (const role of ["sfa_app", "sfa_platform"] as const) {
      const password = passwords[role];
      if (!password) continue;
      // ALTER ROLE takes no bind parameters; the verifier is escaped by the driver.
      const verifier = client.escapeLiteral(scramSha256Verifier(password));
      await client.query(`ALTER ROLE ${role} WITH LOGIN PASSWORD ${verifier}`);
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
