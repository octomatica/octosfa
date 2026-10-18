// `pnpm --filter @sfa/db db:migrate` — separate step before the API rollout (RFC-3).
// Also creates the monthly partitions of the next twelve months (ensureMonthPartitions).
// DATABASE_URL: schema owner. SFA_APP_DB_PASSWORD / SFA_PLATFORM_DB_PASSWORD: optional, enable
// LOGIN for the application roles with these passwords (secrets of the environment).
import { ensureMonthPartitions, runMigrations, setRolePasswords } from "../src/migrate.ts";

const ownerUrl = process.env.DATABASE_URL;
if (!ownerUrl) {
  console.error("DATABASE_URL is not set (owner connection for migrations)");
  process.exit(1);
}
await runMigrations(ownerUrl);
await ensureMonthPartitions(ownerUrl);
await setRolePasswords(ownerUrl, {
  sfa_app: process.env.SFA_APP_DB_PASSWORD,
  sfa_platform: process.env.SFA_PLATFORM_DB_PASSWORD,
});
console.log("migrations applied");
