// S0-D6 / gate 6 (ADR-0005): migrations of the PR on top of the `main` schema with data.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import { createDatabase, MIGRATIONS_TIMEOUT, ownerQuery, pgCode, seedFile } from "../test/db.ts";
import { checkMigrationHistory, runMigrationGate } from "./gate.ts";
import { migrationsFolder, readJournal } from "./migrate.ts";

const tmp = mkdtempSync(join(tmpdir(), "sfa-gate-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;
/** Copy of the package migrations, optionally with one more migration appended. */
function migrations(extra?: { sql: string; when?: number }): string {
  const dir = join(tmp, `m${n++}`);
  cpSync(migrationsFolder, dir, { recursive: true });
  if (extra) {
    const journalFile = join(dir, "meta", "_journal.json");
    const journal = JSON.parse(readFileSync(journalFile, "utf8"));
    const last = journal.entries.at(-1);
    const tag = `${String(journal.entries.length).padStart(4, "0")}_gate_check`;
    journal.entries.push({
      ...last,
      idx: journal.entries.length,
      tag,
      when: extra.when ?? last.when + 1,
    });
    writeFileSync(journalFile, JSON.stringify(journal));
    writeFileSync(join(dir, `${tag}.sql`), extra.sql);
  }
  return dir;
}

const BREAKING = `ALTER TABLE "tenant" ADD COLUMN "region" text NOT NULL;`;

// Each test applies the whole set of migrations, some twice (base and head).
describe("runMigrationGate", { timeout: MIGRATIONS_TIMEOUT }, () => {
  test("no base yet: head migrations are applied to the empty database", async () => {
    const ownerUrl = await createDatabase();
    await runMigrationGate({
      ownerUrl,
      baseFolder: join(tmp, "missing"),
      headFolder: migrations(),
    });
    const [row] = await ownerQuery(
      ownerUrl,
      `SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`,
    );
    expect(row?.n).toBe(readJournal(migrationsFolder).length);
  });

  test("base migrations + seed + compatible head migration pass", async () => {
    const ownerUrl = await createDatabase();
    await runMigrationGate({
      ownerUrl,
      baseFolder: migrations(),
      baseSeed: seedFile,
      headFolder: migrations({ sql: `ALTER TABLE "tenant" ADD COLUMN "region" text;` }),
    });
    const [row] = await ownerQuery(
      ownerUrl,
      `SELECT count(*)::int AS n FROM tenant WHERE region IS NULL`,
    );
    expect(row?.n).toBe(2);
  });

  test("a migration that breaks on the non-empty base schema fails the gate", async () => {
    const ownerUrl = await createDatabase();
    const gate = runMigrationGate({
      ownerUrl,
      baseFolder: migrations(),
      baseSeed: seedFile,
      headFolder: migrations({ sql: BREAKING }),
    });
    await expect(gate).rejects.toSatisfy((e) => pgCode(e) === "23502");
  });

  test("the same migration passes on an empty schema: the gate fails because of data", async () => {
    const ownerUrl = await createDatabase();
    await runMigrationGate({ ownerUrl, headFolder: migrations({ sql: BREAKING }) });
  });
});

describe("checkMigrationHistory", () => {
  test("accepts appended migrations", () => {
    expect(() =>
      checkMigrationHistory(migrations(), migrations({ sql: "SELECT 1;" })),
    ).not.toThrow();
  });

  test("rejects a modified base migration", () => {
    const head = migrations();
    writeFileSync(join(head, "0000_tables.sql"), "-- changed");
    expect(() => checkMigrationHistory(migrations(), head)).toThrow(/0000_tables .* modified/);
  });

  test("rejects a removed base migration", () => {
    const base = migrations({ sql: "SELECT 1;" });
    expect(() => checkMigrationHistory(base, migrations())).toThrow(
      /removed, renamed or reordered/,
    );
  });

  test("rejects a new migration older than the last base one (drizzle would skip it)", () => {
    const first = readJournal(migrationsFolder)[0]?.when ?? 0;
    const head = migrations({ sql: "SELECT 1;", when: first });
    expect(() => checkMigrationHistory(migrations(), head)).toThrow(/older than the last base/);
  });
});
