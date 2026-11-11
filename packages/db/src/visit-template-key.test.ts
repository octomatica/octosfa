// Migration 0012 (ADR-0017 п. 1, issue #88): visit.template_key becomes NOT NULL. Rows without a
// key get the only template of their config version; anything else stops the migration.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "vitest";
import {
  A,
  A_ROWS,
  ADMIN_USER,
  createDatabase,
  MIGRATIONS_TIMEOUT,
  ownerQuery,
  pgCode,
  seedFile,
} from "../test/db.ts";
import { migrationsFolder, runMigrations, runSqlFile } from "./migrate.ts";

const NOT_NULL_TAG = "0012_visit_template_key_not_null";

const tmp = mkdtempSync(join(tmpdir(), "sfa-template-key-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

/** Migrations up to, not including, 0012: the schema the environments had before it. */
function migrationsBefore(): string {
  const dir = join(tmp, "before");
  cpSync(migrationsFolder, dir, { recursive: true });
  const journalFile = join(dir, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalFile, "utf8"));
  const at = journal.entries.findIndex((e: { tag: string }) => e.tag === NOT_NULL_TAG);
  expect(at).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, at);
  writeFileSync(journalFile, JSON.stringify(journal));
  return dir;
}

const template = (key: string) => ({ key, title: key, blocks: [] });

/**
 * gate/seed.sql matches the latest schema; its rows of tables created after 0012 (from the «Slice 2»
 * section on) are left out.
 */
function seedBefore(): string {
  const file = join(tmp, "seed-before.sql");
  const seed = readFileSync(seedFile, "utf8");
  const at = seed.indexOf("\n-- Slice 2:");
  expect(at).toBeGreaterThan(0);
  writeFileSync(file, seed.slice(0, at));
  return file;
}

/** Seeded database before 0012 with versions 2 (one template) and 3 (two) in project A. */
async function databaseBefore(): Promise<string> {
  const ownerUrl = await createDatabase();
  await runMigrations(ownerUrl, migrationsBefore());
  await runSqlFile(ownerUrl, seedBefore());
  const versions = [
    [2, [template("only_one")]],
    [3, [template("first"), template("second")]],
  ] as const;
  for (const [version, templates] of versions) {
    await ownerQuery(
      ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, $3, $4, $5)`,
      [A.tenant, A.project, version, { schema_version: 1, templates }, ADMIN_USER],
    );
  }
  return ownerUrl;
}

/** A visit of project A on `version` stored without a template key. */
async function visitWithoutKey(ownerUrl: string, version: number): Promise<string> {
  const [row] = await ownerQuery<{ id: string }>(
    ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, status,
                        started_at, finished_at, local_date, device_time, content_hash)
     VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, 'completed', now(), now(), '2026-10-17',
             now(), 'h') RETURNING id`,
    [A.tenant, A.project, A.user, A_ROWS.outlet, version],
  );
  if (!row) throw new Error("visit not inserted");
  return row.id;
}

async function templateKey(ownerUrl: string, id: string): Promise<string | null> {
  const [row] = await ownerQuery<{ template_key: string | null }>(
    ownerUrl,
    `SELECT template_key FROM visit WHERE id = $1`,
    [id],
  );
  return row?.template_key ?? null;
}

async function nullable(ownerUrl: string): Promise<string | undefined> {
  const [row] = await ownerQuery<{ is_nullable: string }>(
    ownerUrl,
    `SELECT is_nullable FROM information_schema.columns
      WHERE table_name = 'visit' AND column_name = 'template_key'`,
  );
  return row?.is_nullable;
}

// Each test applies the migrations after 0011 to a database of its own.
describe("visit.template_key NOT NULL (0012)", { timeout: MIGRATIONS_TIMEOUT }, () => {
  test("a visit without a key gets the only template of its version; keys already set stay", async () => {
    const ownerUrl = await databaseBefore();
    const visit = await visitWithoutKey(ownerUrl, 2);

    await runMigrations(ownerUrl);

    expect(await templateKey(ownerUrl, visit)).toBe("only_one");
    expect(await templateKey(ownerUrl, A_ROWS.visit)).toBe("gate_visit");
    expect(await nullable(ownerUrl)).toBe("NO");
  });

  test("a visit whose version has several templates stops the migration; nothing changes", async () => {
    const ownerUrl = await databaseBefore();
    const single = await visitWithoutKey(ownerUrl, 2);
    await visitWithoutKey(ownerUrl, 3);

    const migration = runMigrations(ownerUrl);
    await expect(migration).rejects.toSatisfy((e) => pgCode(e) === "23502");

    expect(await templateKey(ownerUrl, single)).toBeNull();
    expect(await nullable(ownerUrl)).toBe("YES");
  });

  test("a visit whose version has no template stops the migration", async () => {
    const ownerUrl = await databaseBefore();
    await ownerQuery(ownerUrl, `UPDATE visit SET template_key = NULL WHERE id = $1`, [
      A_ROWS.visit,
    ]);

    await expect(runMigrations(ownerUrl)).rejects.toSatisfy((e) => pgCode(e) === "23502");
    expect(await nullable(ownerUrl)).toBe("YES");
  });

  test("after it, a visit without a key is refused", async () => {
    const ownerUrl = await databaseBefore();
    await runMigrations(ownerUrl);
    await expect(visitWithoutKey(ownerUrl, 2)).rejects.toSatisfy((e) => pgCode(e) === "23502");
  });
});
