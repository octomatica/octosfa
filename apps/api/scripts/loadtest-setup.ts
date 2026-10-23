// Project of the load test (task 7.14, ADR-0093) on the temporary stand: the client, the project and
// its team, outlets, SKU, lists, template and plan through the admin API (`setupLoadProject`), then
// the visits of the last working day built but not sent (`captureVisits`) — k6 sends them in the
// evening peak. In the API container of the stand (`infra/loadtest/run.sh`):
//   node apps/api/scripts/loadtest-setup.ts --platform-admin <email> --out /out [--workers 1000]
// Writes into --out: project.json (ids, the Project admin, the peak day), credentials.csv
// (email,password of the new accounts: test accounts of a throwaway database) and visits.ndjson.
// Env: as the API (DATABASE_URL_APP, DATABASE_URL_PLATFORM, JWT_SECRET), SENTRY_ENVIRONMENT
// `loadtest` or `local`.
import { createWriteStream, readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { buildApp } from "../src/app.ts";
import { ConfigError, loadConfig } from "../src/config.ts";
import { addDays, localDate } from "../src/demo-visits.ts";
import {
  captureVisits,
  LOADTEST_ENVIRONMENTS,
  peakDay,
  setupLoadProject,
} from "../src/loadtest.ts";
import { createLogger } from "../src/logger.ts";
import { operatorTokens } from "../src/modules/auth/index.ts";
import { createServices } from "../src/services.ts";

const USAGE =
  "usage: loadtest-setup.ts --platform-admin <email> --out <dir> [--workers 1000] [--outlets 50]";

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      "platform-admin": { type: "string" },
      out: { type: "string" },
      workers: { type: "string", default: "1000" },
      outlets: { type: "string", default: "50" },
    },
  });
  const workers = Number(values.workers);
  const outlets = Number(values.outlets);
  const admin = values["platform-admin"];
  const out = values.out;
  if (
    !admin ||
    !out ||
    !Number.isInteger(workers) ||
    workers < 1 ||
    !Number.isInteger(outlets) ||
    outlets < 5
  ) {
    console.log(USAGE);
    return 1;
  }
  const environment = process.env.SENTRY_ENVIRONMENT || "local";
  if (!LOADTEST_ENVIRONMENTS.includes(environment)) {
    console.log(
      `error: the load test is for ${LOADTEST_ENVIRONMENTS.join(" and ")}, not "${environment}"`,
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
  const logger = createLogger("warn");
  const services = createServices(config, logger, { now: clock.now });
  try {
    const app = await buildApp({ ...services, logger });
    const tokens = operatorTokens({
      db: services.authDb,
      jwtSecret: config.jwtSecret,
      now: clock.now,
      logger,
    });
    const token = async (email: string, surface: "admin" | "mobile") => {
      const t = await tokens.issue(email, surface);
      if (!t) throw new Error(`no active account ${email}`);
      return t;
    };
    const demoDir = new URL("../../../demo/", import.meta.url);
    const today = localDate(now, "Europe/Warsaw");
    const project = await setupLoadProject(
      {
        app,
        token: (email) => token(email, "admin"),
        demo: (file) => readFileSync(new URL(file, demoDir)),
        expandPlans: () => services.plans.expandAll(),
        log: (line) => console.log(line),
      },
      {
        platformAdmin: admin,
        tenant: "Load test",
        project: "Load test",
        workers,
        outletsPerWorker: outlets,
        // Before the year of history (infra/loadtest/history.sql).
        validFrom: addDays(today, -400),
      },
    );
    await writeFile(
      join(out, "credentials.csv"),
      `email,password\n${project.credentials.map((c) => `${c.email},${c.password}`).join("\n")}\n`,
      { mode: 0o600 },
    );

    const day = peakDay(today);
    const file = createWriteStream(join(out, "visits.ndjson"));
    const summary = await captureVisits(
      {
        app,
        clock,
        expandPlans: () => services.plans.expandAll(),
        token,
        photos: { before: [], after: [], other: [] },
        log: (line) => console.log(line),
      },
      { projectId: project.projectId, adminEmail: project.projectAdmin, day },
      new Date(),
      (visit) => file.write(`${JSON.stringify(visit)}\n`),
    );
    await new Promise<void>((resolve, reject) =>
      file.end((err?: Error | null) => (err ? reject(err) : resolve())),
    );
    await writeFile(
      join(out, "project.json"),
      `${JSON.stringify(
        {
          tenant_id: project.tenantId,
          project_id: project.projectId,
          project_admin: project.projectAdmin,
          peak_day: day,
          history_until: addDays(day, -1),
        },
        null,
        2,
      )}\n`,
    );
    await app.close();
    const { failures, ...counts } = summary;
    console.log(
      JSON.stringify(
        { ...counts, workers: counts.workers.length, failures: failures.length },
        null,
        2,
      ),
    );
    for (const f of failures.slice(0, 20)) console.log(`failed: ${f}`);
    return failures.length === 0 ? 0 : 1;
  } finally {
    await services.close();
  }
}

process.exitCode = await main();
