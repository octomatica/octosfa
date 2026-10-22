// Two weeks of demo visits on staging (task 5.15, ADR-0077): the field workers of the demo project
// with a visit plan make their planned visits of the past days through the API, as their phones
// would have. On staging, in the running API container (it has the environment of the API):
//   docker exec octosfa-staging-api-1 node apps/api/scripts/seed-demo-visits.ts \
//     --tenant Demo --project "Demo Merch" --admin pa.demo@example.com [--days 14] \
//     [--workers merch@example.com,merch2@example.com] [--seed demo]
// `--project <id>` without `--tenant` names the project by id. Env: DATABASE_URL_APP,
// DATABASE_URL_PLATFORM, JWT_SECRET and the photo storage S3_*; no passwords are needed. A rerun
// sends the same visits again: the server answers «already accepted».
import { readdir, readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { buildApp } from "../src/app.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { DEMO_ENVIRONMENTS, type DemoPhotos, seedDemoVisits } from "../src/demo-visits.ts";
import { createLogger } from "../src/logger.ts";
import { operatorTokens } from "../src/modules/auth/index.ts";
import { projectMembers } from "../src/modules/projects/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: seed-demo-visits.ts --tenant <client> --project <name> | --project <id>, --admin <email> [--days 14] [--workers a@x,b@y] [--seed demo]";

async function main(): Promise<number> {
  let args: ReturnType<typeof parse>;
  try {
    args = parse();
  } catch (err) {
    console.log(`error: ${err instanceof Error ? err.message : String(err)}\n${USAGE}`);
    return 1;
  }
  const { project, tenant, admin, days, workers, seed } = args.values;
  const count = Number(days);
  if (!project || !admin || !Number.isInteger(count) || count < 1 || count > 60) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!DEMO_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: demo visits are for ${DEMO_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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

  let now = new Date();
  const clock = { now: () => now, set: (at: Date) => (now = at) };
  let projectId = "";
  const logger = createLogger("warn");
  const services = createServices(config, logger, {
    now: clock.now,
    // The moved clock expands the plan of this project only.
    liveProjects: (all) => all.filter((p) => p.id === projectId),
  });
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
    projectId = found.id;
    const app = await buildApp({ ...services, logger }, { minAppVersion: config.minAppVersion });
    const tokens = operatorTokens({
      db: services.authDb,
      jwtSecret: config.jwtSecret,
      now: clock.now,
      logger,
    });
    if (!config.photoStorage)
      console.log("warning: no photo storage (S3_*): photos are not uploaded");
    const summary = await seedDemoVisits(
      {
        app,
        clock,
        expandPlans: () => services.plans.expandAll(),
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
        photos: await readPhotos(),
        log: (line) => console.log(line),
      },
      {
        projectId,
        adminEmail: admin,
        workers: workers
          ?.split(",")
          .map((w) => w.trim())
          .filter((w) => w !== ""),
        days: count,
        seed: seed ?? "demo",
      },
      new Date(),
    );
    await app.close();
    const { failures, ...counts } = summary;
    console.log(JSON.stringify({ ...counts, failures: failures.length }, null, 2));
    for (const f of failures.slice(0, 20)) console.log(`failed: ${f}`);
    return failures.length === 0 ? 0 : 1;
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
      days: { type: "string", default: "14" },
      workers: { type: "string" },
      seed: { type: "string" },
    },
  });
}

/** The sample shelf photos next to this script: `shelf-1…2` before, `shelf-3…` after, `pos-*`. */
async function readPhotos(): Promise<DemoPhotos> {
  const dir = new URL("./demo-photos/", import.meta.url);
  const photos = { before: [] as Buffer[], after: [] as Buffer[], other: [] as Buffer[] };
  for (const name of (await readdir(dir)).sort()) {
    if (!name.endsWith(".jpg")) continue;
    const bytes = await readFile(new URL(name, dir));
    if (name === "shelf-1.jpg" || name === "shelf-2.jpg") photos.before.push(bytes);
    else if (name.startsWith("shelf-")) photos.after.push(bytes);
    else photos.other.push(bytes);
  }
  return photos;
}

process.exitCode = await main();
