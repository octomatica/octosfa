// A demo conversation of the messenger on staging (task M.12, ADR-0115): «Announcements» with a
// PDF, the team chat of a supervisor with a task card and a photo answer, a direct chat with the
// office. On staging, in the running API container (it has the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/seed-demo-chats.ts \
//     --tenant Demo --project "Demo Merch" --admin pa.demo@example.com \
//     [--supervisor sup.demo@example.com] [--seed demo]
// The messenger must be on in the project (Settings → Messenger). `--project <id>` without
// `--tenant` names the project by id. Env: DATABASE_URL_APP, DATABASE_URL_PLATFORM, JWT_SECRET and
// the photo storage S3_*; no passwords are needed. A rerun sends the same messages: the server
// keeps one of each. Refuses outside the local and staging environments.
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildApp } from "../src/app.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DemoChatError, seedDemoChats } from "../src/demo-chats.ts";
import { DEMO_ENVIRONMENTS } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { operatorTokens } from "../src/modules/auth/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: seed-demo-chats.ts --tenant <client> --project <name> | --project <id>, --admin <email> [--supervisor <email>] [--seed demo]";

async function main(): Promise<number> {
  let values: ReturnType<typeof parse>["values"];
  try {
    values = parse().values;
  } catch (err) {
    console.log(`error: ${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
    return 1;
  }
  const { project, tenant, admin, supervisor, seed } = values;
  if (!project || !admin) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo chats are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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
    if (!config.photoStorage) {
      // The PDF of «Announcements» and the photo go to the storage of the API.
      console.log("error: no file storage (S3_*): the chats carry a PDF and a photo");
      return 1;
    }
    try {
      const summary = await seedDemoChats(
        {
          app,
          async token(email, surface) {
            const token = await tokens.issue(email, surface);
            if (!token) throw new Error(`no active account ${email}`);
            return token;
          },
          upload: config.photoStorage
            ? async (url, headers, body) => {
                const res = await fetch(url, { method: "PUT", headers, body });
                if (!res.ok) throw new Error(`photo upload: ${res.status} ${await res.text()}`);
              }
            : undefined,
          photo: await readFile(new URL("./demo-photos/shelf-3.jpg", import.meta.url)),
          log: (line) => console.log(line),
        },
        {
          projectId: found.id,
          adminEmail: admin,
          supervisorEmail: supervisor,
          seed: seed ?? "demo",
        },
      );
      console.log(JSON.stringify(summary, null, 2));
      return 0;
    } catch (err) {
      if (!(err instanceof DemoChatError)) throw err;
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
      supervisor: { type: "string" },
      seed: { type: "string" },
    },
  });
}

process.exitCode = await main();
