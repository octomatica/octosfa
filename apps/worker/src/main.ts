// The worker process (RFC-3, ADR-0064): marts from rpt_outbox. Like the API, `start` loads the
// configuration, connects as sfa_app and returns `undefined` after a `fatal` line when it cannot
// start; bin/worker.ts turns that into the exit code.
import type { Server } from "node:http";
import { createAppDatabase } from "@sfa/db";
import type { DestinationStream } from "pino";
import { ConfigError, loadConfig, type WorkerConfig } from "./config.ts";
import { createErrorReporter } from "./errors.ts";
import { startHealthServer } from "./health.ts";
import { createLogger } from "./logger.ts";
import { errorCode } from "./marts/outbox.ts";
import { needsFirstFill, projectContexts, rebuildProject } from "./marts/rebuild.ts";
import { createMartWorker, type MartWorker } from "./marts/worker.ts";

export interface Running {
  worker: MartWorker;
  health: Server;
  /** Stops the loop, waits for the running round, closes the pool. */
  stop(): Promise<void>;
}

export async function start(
  env: Record<string, string | undefined>,
  destination?: DestinationStream,
): Promise<Running | undefined> {
  let config: WorkerConfig;
  try {
    config = loadConfig(env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    createLogger("info", destination).fatal({ problems: err.problems }, "invalid configuration");
    return undefined;
  }
  const logger = createLogger(config.logLevel, destination);
  const errors = config.sentry ? createErrorReporter(config.sentry) : undefined;
  const db = createAppDatabase(
    { connectionString: config.databaseUrlApp, connectionTimeoutMillis: 3_000, max: 5 },
    { onError: (err) => logger.warn({ code: errorCode(err) }, "database connection lost") },
  );
  const worker = createMartWorker({ db, logger, errors, pollSeconds: config.pollSeconds });
  let health: Server;
  try {
    health = await startHealthServer(
      {
        db,
        lastBeat: worker.lastBeat,
        staleAfterMs: Math.max(300_000, config.pollSeconds * 3_000),
      },
      config.healthPort,
    );
  } catch (err) {
    logger.fatal({ err }, "failed to start");
    await Promise.all([db.close(), errors?.close()]);
    return undefined;
  }
  logger.info({ port: (health.address() as { port: number }).port }, "worker started");

  let stopping = false;
  const stop = async () => {
    stopping = true;
    await worker.stop();
    await new Promise((resolve) => health.close(resolve));
    await Promise.all([db.close(), errors?.close()]);
  };
  // First filling before the loop (ADR-0064 п. 4): marts of projects that have data but were never
  // filled — every project of staging when the worker first starts. Events wait meanwhile.
  void (async () => {
    try {
      for (const project of await projectContexts(db)) {
        if (stopping) return;
        if (!(await needsFirstFill(db, project))) continue;
        const { days } = await rebuildProject(db, project, { onProgress: worker.beat });
        logger.info({ project: project.projectId, days }, "marts: first filling done");
      }
    } catch (err) {
      logger.error({ code: errorCode(err) }, "marts: first filling failed");
      errors?.captureJobError(err, { job: "marts.first_fill" });
    }
    if (!stopping) worker.start();
  })();
  return { worker, health, stop };
}
