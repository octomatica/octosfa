// Old photos for the demo of photo retention on staging (task 7.16, S7-3, ADR-0086). The demo
// visits (seed-demo-visits.ts) upload photos by the real clock, so none of them is near its term;
// this moves the term of the photos of the project that go first, as if they had been uploaded
// earlier. On staging, in the running API container (it has the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/expire-demo-photos.ts \
//     --tenant Demo --project "Demo Merch" [--count 20] [--days 10]
// `--days 10` — in 10 days: the reminder of the home page («2 weeks»); `--days 0` — due now: the
// worker deletes their files within the hour (retention is hourly). `--project <id>` without
// `--tenant` names the project by id. Env: DATABASE_URL_APP, DATABASE_URL_PLATFORM, JWT_SECRET.
// Refuses outside the local and staging environments, as seed-demo-visits.ts does.
import { parseArgs } from "node:util";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DEMO_ENVIRONMENTS } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { projectMembers, projectSettings } from "../src/modules/projects/index.ts";
import { expireDemoPhotos } from "../src/modules/visits/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: expire-demo-photos.ts --tenant <client> --project <name> | --project <id> [--count 20] [--days 10]";

async function main(): Promise<number> {
  let values: ReturnType<typeof parse>["values"];
  try {
    values = parse().values;
  } catch (err) {
    console.log(`error: ${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
    return 1;
  }
  const count = Number(values.count);
  const days = Number(values.days);
  if (
    !values.project ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 10_000 ||
    !Number.isInteger(days) ||
    days < -365 ||
    days > 365
  ) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo photos are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
    );
    return 1;
  }
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig(process.env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    console.log(`error: ${err.problems.join("; ")}`);
    return 1;
  }
  const services = createServices(config, createLogger("warn"));
  try {
    const { tenant, project } = values;
    const found = await projectMembers(services.db, services.authDb).find(
      tenant ? { tenant, name: project } : { id: project },
    );
    if (!found) {
      console.log(
        tenant
          ? `error: no project "${project}" of client "${tenant}"`
          : `error: no project ${project}`,
      );
      return 1;
    }
    const moved = await expireDemoPhotos(
      services.db,
      projectSettings,
      { tenantId: found.tenantId, projectId: found.id },
      { count, days, now: new Date() },
    );
    console.log(
      JSON.stringify({ photos: moved.photos, expires_at: moved.expiresAt.toISOString() }, null, 2),
    );
    return 0;
  } finally {
    await services.close();
  }
}

function parse() {
  return parseArgs({
    options: {
      tenant: { type: "string" },
      project: { type: "string" },
      count: { type: "string", default: "20" },
      days: { type: "string", default: "10" },
    },
  });
}

process.exitCode = await main();
