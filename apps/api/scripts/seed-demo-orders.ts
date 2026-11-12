// Orders of the demo project on staging (task O.17, ADR-0142): the directories of orders over the
// outlets and SKU of the project (the files of demo/orders/), the settings «Заказы» on and «Может
// создавать заказы» for the field workers named. On staging, in the running API container (it has
// the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/seed-demo-orders.ts \
//     --tenant Demo --project "Demo Merch" --admin pa.demo@example.com \
//     --workers merch@example.com[,other@example.com]
// `--project <id>` without `--tenant` names the project by id. Env: DATABASE_URL_APP,
// DATABASE_URL_PLATFORM and JWT_SECRET; no passwords are needed. A rerun imports the same rows:
// every file answers «unchanged». Refuses outside the local and staging environments.
import { parseArgs } from "node:util";
import { buildApp } from "../src/app.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DemoOrderError, seedDemoOrders } from "../src/demo-orders.ts";
import { DEMO_ENVIRONMENTS } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { operatorTokens } from "../src/modules/auth/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: seed-demo-orders.ts --tenant <client> --project <name> | --project <id>, --admin <email> --workers <email>[,<email>]";

async function main(): Promise<number> {
  let values: ReturnType<typeof parse>["values"];
  try {
    values = parse().values;
  } catch (err) {
    console.log(`error: ${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
    return 1;
  }
  const { project, tenant, admin } = values;
  const workers = (values.workers ?? "")
    .split(",")
    .map((w) => w.trim())
    .filter((w) => w !== "");
  if (!project || !admin || workers.length === 0) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo orders are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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
      const summary = await seedDemoOrders(
        {
          app,
          async token(email) {
            const token = await tokens.issue(email, "admin");
            if (!token) throw new DemoOrderError(`no active account ${email}`);
            return token;
          },
          log: (line) => console.log(line),
        },
        { projectId: found.id, adminEmail: admin, workers },
      );
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    } catch (err) {
      if (!(err instanceof DemoOrderError)) throw err;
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
      workers: { type: "string" },
    },
  });
}

process.exitCode = await main();
