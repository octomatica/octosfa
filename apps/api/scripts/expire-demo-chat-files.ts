// Files of the messenger due now, for the demo of C-8 on staging (task M.12, ADR-0115). The demo
// chats (seed-demo-chats.ts) upload by the real clock, so no file is near its term; this moves the
// term of the first files of sent messages of the project. On staging, in the running API
// container (it has the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/expire-demo-chat-files.ts \
//     --tenant Demo --project "Demo Merch" [--count 1] [--days 0] [--kind photo|file] [--ids <id,id>]
// `--days 0` — due now: the worker deletes the files within the hour (retention is hourly), and
// the chats show «Deleted after the storage period»; the text of the message stays. `--project
// <id>` without `--tenant` names the project by id. Env: DATABASE_URL_APP, DATABASE_URL_PLATFORM,
// JWT_SECRET. Refuses outside the local and staging environments, as seed-demo-visits.ts does.
import { parseArgs } from "node:util";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DEMO_ENVIRONMENTS } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { expireDemoChatFiles } from "../src/modules/chat/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";
import { createServices } from "../src/services.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const USAGE =
  "usage: expire-demo-chat-files.ts --tenant <client> --project <name> | --project <id> [--count 1] [--days 0] [--kind photo|file] [--ids <id,id>]";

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
    days < 0 ||
    days > 365 ||
    (values.kind !== undefined && values.kind !== "photo" && values.kind !== "file") ||
    (values.ids !== undefined && !values.ids.split(",").every((id) => UUID.test(id.trim())))
  ) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo chat files are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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
    const moved = await expireDemoChatFiles(
      services.db,
      { tenantId: found.tenantId, projectId: found.id },
      {
        ids: values.ids?.split(",").map((id) => id.trim()),
        kind: values.kind as "photo" | "file" | undefined,
        count,
        days,
        now: new Date(),
      },
    );
    console.log(
      JSON.stringify({ files: moved.files, expires_at: moved.expiresAt.toISOString() }, null, 2),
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
      count: { type: "string", default: "1" },
      days: { type: "string", default: "0" },
      kind: { type: "string" },
      ids: { type: "string" },
    },
  });
}

process.exitCode = await main();
