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
  const worker = createMartWorker({
    db,
    logger,
    errors,
    pollSeconds: config.pollSeconds,
    firstFill: true,
  });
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

  // The first round fills never-filled projects before their events (ADR-0064 п. 4).
  worker.start();
  const stop = async () => {
    await worker.stop();
    await new Promise((resolve) => health.close(resolve));
    await Promise.all([db.close(), errors?.close()]);
  };
  return { worker, health, stop };
}
