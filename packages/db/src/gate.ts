// Gate 6 of RFC-3 before the first release (ADR-0005): apply the migrations of `main` to an empty
// database, fill it with representative rows (gate/seed.sql of `main`), then apply the migrations
// of the PR. Any failure makes CI red. After slice 7 the base becomes the last release's schema.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readJournal, runMigrations, runSqlFile } from "./migrate.ts";

export interface GateOptions {
  /** Owner connection to an empty database. */
  ownerUrl: string;
  /** Migrations folder of the base (`main`); absent when the base has no migrations yet. */
  baseFolder?: string | undefined;
  /** Seed for the base schema; absent when the base has none. */
  baseSeed?: string | undefined;
  /** Migrations folder of the PR. */
  headFolder: string;
}

/**
 * Migrations already in the base must stay as they are, and new ones must come after them:
 * the drizzle migrator silently skips a migration older than the last applied one.
 */
export function checkMigrationHistory(baseFolder: string, headFolder: string): void {
  const base = readJournal(baseFolder);
  const head = readJournal(headFolder);
  base.forEach((entry, i) => {
    const same = head[i];
    if (!same || same.tag !== entry.tag || same.when !== entry.when) {
      throw new Error(`migration ${entry.tag} of the base was removed, renamed or reordered`);
    }
    const sql = (folder: string) => readFileSync(join(folder, `${entry.tag}.sql`), "utf8");
    if (sql(baseFolder) !== sql(headFolder)) {
      throw new Error(`migration ${entry.tag} of the base was modified; add a new migration`);
    }
  });
  const lastBase = base.at(-1)?.when ?? 0;
  for (const entry of head.slice(base.length)) {
    if (entry.when <= lastBase) {
      throw new Error(
        `migration ${entry.tag} is older than the last base migration; regenerate it after rebasing`,
      );
    }
  }
}

export async function runMigrationGate(options: GateOptions): Promise<void> {
  const { ownerUrl, baseFolder, baseSeed, headFolder } = options;
  const hasBase = baseFolder !== undefined && existsSync(join(baseFolder, "meta", "_journal.json"));
  if (hasBase) {
    checkMigrationHistory(baseFolder, headFolder);
    await runMigrations(ownerUrl, baseFolder);
    if (baseSeed !== undefined && existsSync(baseSeed)) await runSqlFile(ownerUrl, baseSeed);
  }
  await runMigrations(ownerUrl, headFolder);
}
