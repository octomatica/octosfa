// Gate 6 (ADR-0005). Usage, from packages/db, DATABASE_URL = owner of an EMPTY database:
//   node scripts/migration-gate.ts --base <base checkout>/packages/db --head .
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { runMigrationGate } from "../src/gate.ts";

const { values } = parseArgs({
  options: { base: { type: "string" }, head: { type: "string", default: "." } },
});
const ownerUrl = process.env.DATABASE_URL;
if (!ownerUrl) {
  console.error("DATABASE_URL is not set (owner of an empty database)");
  process.exit(1);
}
const base = values.base === undefined ? undefined : resolve(values.base);
await runMigrationGate({
  ownerUrl,
  baseFolder: base && join(base, "drizzle"),
  baseSeed: base && join(base, "gate", "seed.sql"),
  headFolder: join(resolve(values.head), "drizzle"),
});
console.log(base ? "base migrations + seed + head migrations applied" : "head migrations applied");
