// Demo points of the location log on staging (task L.7, ADR-0124): the points the phones of the
// demo field workers would have measured during their demo visits (seed-demo-visits.ts). On staging,
// in the running API container (it has the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/seed-demo-location.ts \
//     --tenant Demo --project "Demo Merch" --admin pa.demo@example.com \
//     [--worker merch@example.com …] [--days 14] [--seed demo]
// The log must be on in the project (Settings → Location log). `--project <id>` without `--tenant`
// names the project by id. Env: DATABASE_URL_APP, DATABASE_URL_PLATFORM, JWT_SECRET; no passwords
// are needed. A rerun sends the same points: the server keeps one of each. Refuses outside the
// local and staging environments.
import { parseArgs } from "node:util";
import { buildApp } from "../src/app.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DemoLocationError, seedDemoLocation } from "../src/demo-location.ts";
import { DEMO_ENVIRONMENTS } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { operatorTokens } from "../src/modules/auth/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: seed-demo-location.ts --tenant <client> --project <name> | --project <id>, --admin <email> [--worker <email>]… [--days 14] [--seed demo]";

async function main(): Promise<number> {
  let values: ReturnType<typeof parse>["values"];
  try {
    values = parse().values;
  } catch (err) {
    console.log(`error: ${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
    return 1;
  }
  const { project, tenant, admin, worker, seed } = values;
  const days = Number(values.days);
  if (!project || !admin || !Number.isInteger(days) || days < 1 || days > 364) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo locations are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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
  const logger = createLogger("warn");
  const services = createServices(config, logger);
  try {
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
    const app = await buildApp({ ...services, logger });
    const tokens = operatorTokens({
      db: services.authDb,
      jwtSecret: config.jwtSecret,
      now: () => new Date(),
      logger,
    });
    try {
      const summary = await seedDemoLocation(
        {
          app,
          async token(email, surface) {
            const token = await tokens.issue(email, surface);
            if (!token) throw new Error(`no active account ${email}`);
            return token;
          },
          now: () => new Date(),
          log: (line) => console.log(line),
        },
        {
          projectId: found.id,
          adminEmail: admin,
          workerEmails: worker,
          days,
          seed: seed ?? "demo",
        },
      );
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    } catch (err) {
      if (!(err instanceof DemoLocationError)) throw err;
      console.log(`error: ${err.message}`);
      return 1;
    } finally {
      await app.close();
    }
  } finally {
    await services.close();
  }
}

function parse() {
  return parseArgs({
    options: {
      tenant: { type: "string" },
      project: { type: "string" },
      admin: { type: "string" },
      worker: { type: "string", multiple: true },
      days: { type: "string", default: "14" },
      seed: { type: "string" },
    },
  });
}

process.exitCode = await main();
