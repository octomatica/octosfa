import type { DestinationStream } from "pino";
import { type App, buildApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { createErrorReporter } from "./errors.ts";
import { createLogger } from "./logger.ts";
import { createServices } from "./services.ts";

export interface Running {
  app: App;
  /** Stops accepting requests, waits for in-flight ones, closes the database pool. */
  stop(): Promise<void>;
}

/**
 * Loads the configuration, connects to the database and starts listening. Returns `undefined`
 * after a `fatal` log line if the API cannot start — invalid environment (the variables are named,
 * never their values) or `listen` failure: the caller exits with a non-zero code.
 */
export async function start(
  env: Record<string, string | undefined>,
  destination?: DestinationStream,
): Promise<Running | undefined> {
  let config: ReturnType<typeof loadConfig>;
  try {
    config = loadConfig(env);
  } catch (err) {
    if (!(err instanceof ConfigError)) throw err;
    createLogger("info", destination).fatal({ problems: err.problems }, "invalid configuration");
    return undefined;
  }

  const logger = createLogger(config.logLevel, destination);
  const errors = config.sentry ? createErrorReporter(config.sentry) : undefined;
  const services = createServices(config, logger, { errors });
  const { auth, plans, accessLog } = services;
  if (!config.photoStorage) logger.warn("photo storage is not configured: photo routes answer 503");
  if (!config.dbKeySecret) {
    logger.warn("DB_KEY_SECRET is not set: database key copy routes answer 503");
  }
  if (!config.connectorSecretKey) {
    logger.warn(
      "CONNECTOR_SECRET_KEY is not set: webhook secrets of orders cannot be issued (503)",
    );
  }
  if (!config.assistant.apiKey)
    logger.info("ANTHROPIC_API_KEY is not set: the help assistant is off");
  const app = await buildApp(
    { ...services, logger, errors },
    {
      adminOrigin: config.adminOrigin,
      trustProxy: config.trustProxy,
    },
  );
  let stopScheduler: (() => Promise<void>) | undefined;
  let stopRetention: (() => Promise<void>) | undefined;
  let stopAccessLogRetention: (() => Promise<void>) | undefined;
  const stop = async () => {
    await Promise.all([stopScheduler?.(), stopRetention?.(), stopAccessLogRetention?.()]);
    await app.close();
    await Promise.all([services.close(), errors?.close()]);
  };
  try {
    await app.listen({ host: config.host, port: config.port });
  } catch (err) {
    logger.fatal({ err }, "failed to start");
    await stop();
    return undefined;
  }
  // ADR-0039 п. 6: the daily expansion of the visit plan runs in the API process.
  stopScheduler = plans.startScheduler({
    logger,
    onError: (err, project) =>
      errors?.captureJobError(err, {
        job: "plan.expand",
        tenant: project.tenantId,
        project: project.id,
      }),
  });
  // ADR-0042 п. 5: the retention of database key copies runs in the API process too.
  stopRetention = auth.startKeyCopyRetention({
    logger,
    onError: (err) => errors?.captureJobError(err, { job: "auth.db_key_retention" }),
  });
  // Slice 7 В5: the access log is kept 24 months; the daily cleanup runs in the API process too.
  stopAccessLogRetention = accessLog.startRetention({
    logger,
    onError: (err) => errors?.captureJobError(err, { job: "access_log.retention" }),
  });
  return { app, stop };
}
