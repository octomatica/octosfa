import { createAppDatabase } from "@sfa/db";
import type { DestinationStream } from "pino";
import { type App, buildApp } from "./app.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { createErrorReporter } from "./errors.ts";
import { createLogger } from "./logger.ts";
import { createAuth, openAuthDatabase } from "./modules/auth/index.ts";
import {
  configCatalog,
  createCatalog,
  importFiles,
  planOutlets,
  reportAttributes,
  syncOutlets,
  syncProducts,
  taskOutlets,
  visitOutlets,
  visitProducts,
} from "./modules/catalog/index.ts";
import { configDocuments, createConfig } from "./modules/config/index.ts";
import { createPlans, planTemplates, syncPlans, visitPlans } from "./modules/plans/index.ts";
import {
  createProjects,
  orgStructure,
  projectDirectory,
  projectLookup,
  projectSettings,
} from "./modules/projects/index.ts";
import { createReports, syncLastPrices } from "./modules/reports/index.ts";
import { createSync, syncState } from "./modules/sync/index.ts";
import { createTasks, syncTasks, visitTasks } from "./modules/tasks/index.ts";
import {
  createS3PhotoStorage,
  createVisits,
  planLinks,
  taskResults,
  teamVisits,
} from "./modules/visits/index.ts";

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
  const db = createAppDatabase(
    {
      connectionString: config.databaseUrlApp,
      // A health-check must answer quickly when Postgres is gone.
      connectionTimeoutMillis: 3_000,
    },
    { onError: (err) => logger.warn({ err }, "database connection lost") },
  );
  const authDb = openAuthDatabase(
    { connectionString: config.databaseUrlPlatform, connectionTimeoutMillis: 3_000 },
    { onError: (err) => logger.warn({ err }, "database connection lost (sfa_platform)") },
  );
  const auth = createAuth({
    db: authDb,
    jwtSecret: config.jwtSecret,
    loginLimits: config.loginLimits,
    refreshRetryWindowSeconds: config.refreshRetryWindowSeconds,
    projects: projectDirectory,
    dbKeySecret: config.dbKeySecret,
  });
  // The sfa_platform pool of `auth` also serves the platform part of `projects` (ADR-0001).
  const projects = createProjects({ appDb: db, platformDb: authDb, auth, files: importFiles });
  const lookup = projectLookup(db, authDb);
  const catalog = createCatalog({ appDb: db, projects: lookup, auth });
  const visitConfig = createConfig({
    appDb: db,
    auth,
    projects,
    catalog: configCatalog,
    plans: planTemplates,
  });
  const plans = createPlans({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    people: lookup,
    outlets: planOutlets,
    configs: configDocuments,
    links: planLinks,
  });
  const photoStorage = config.photoStorage ? createS3PhotoStorage(config.photoStorage) : undefined;
  const visits = createVisits({
    appDb: db,
    auth,
    projects: projectSettings,
    outlets: visitOutlets,
    plans: visitPlans,
    products: visitProducts,
    tasks: visitTasks,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    people: lookup,
    org: orgStructure,
    configs: configDocuments,
    storage: photoStorage,
  });
  const tasks = createTasks({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    outlets: visitOutlets,
    targets: taskOutlets,
    results: taskResults,
    settings: projectSettings,
    storage: photoStorage,
  });

  const reports = createReports({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    configs: configDocuments,
    attributes: reportAttributes,
    settings: projectSettings,
    sync: syncState,
    storage: photoStorage,
  });

  const sync = createSync({
    appDb: db,
    auth,
    outlets: syncOutlets,
    products: syncProducts,
    configs: configDocuments,
    plans: syncPlans,
    tasks: syncTasks,
    org: orgStructure,
    visits: teamVisits,
    outletNames: visitOutlets,
    settings: projectSettings,
    lastPrices: syncLastPrices,
    minAppVersion: config.minAppVersion,
  });
  if (!config.photoStorage) logger.warn("photo storage is not configured: photo routes answer 503");
  if (!config.dbKeySecret) {
    logger.warn("DB_KEY_SECRET is not set: database key copy routes answer 503");
  }
  const app = await buildApp(
    {
      db,
      logger,
      auth,
      projects,
      catalog,
      config: visitConfig,
      visits,
      sync,
      plans,
      tasks,
      reports,
      errors,
    },
    {
      adminOrigin: config.adminOrigin,
      trustProxy: config.trustProxy,
      minAppVersion: config.minAppVersion,
    },
  );
  let stopScheduler: (() => Promise<void>) | undefined;
  let stopRetention: (() => Promise<void>) | undefined;
  const stop = async () => {
    await Promise.all([stopScheduler?.(), stopRetention?.()]);
    await app.close();
    await Promise.all([db.close(), authDb.close(), errors?.close()]);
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
  return { app, stop };
}
