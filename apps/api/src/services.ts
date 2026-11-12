// The modules of the API wired together from the configuration (task 0.9 onwards): the server
// (`main.ts`) and the operator tools that run the API in their own process (the demo visits of
// staging, task 5.15, ADR-0077) build the same graph, so a new dependency of a module is added once.
import { type AppDatabase, createAppDatabase } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import type { AppDeps } from "./app.ts";
import type { AppConfig } from "./config.ts";
import type { ErrorReporter } from "./errors.ts";
import { type AccessLog, createAccessLog } from "./modules/access-log/index.ts";
import { createAssistant } from "./modules/assistant/index.ts";
import { type AuthDatabase, createAuth, openAuthDatabase } from "./modules/auth/index.ts";
import {
  configCatalog,
  createCatalog,
  importFiles,
  orderCatalog,
  planOutlets,
  reportAttributes,
  syncOutlets,
  syncProducts,
  taskOutlets,
  visitOutlets,
  visitProducts,
} from "./modules/catalog/index.ts";
import { createChat } from "./modules/chat/index.ts";
import { configDocuments, createConfig } from "./modules/config/index.ts";
import { createLocation } from "./modules/location/index.ts";
import { createOrders, syncOrders, visitOrders } from "./modules/orders/index.ts";
import { createPlans, planTemplates, syncPlans, visitPlans } from "./modules/plans/index.ts";
import {
  createProjects,
  orgStructure,
  projectDirectory,
  projectLookup,
  projectNameDirectory,
  projectSettings,
} from "./modules/projects/index.ts";
import { createReleases } from "./modules/releases/index.ts";
import { createReports, syncLastPrices } from "./modules/reports/index.ts";
import { createSync, syncState } from "./modules/sync/index.ts";
import { createTasks, syncTasks, visitTasks } from "./modules/tasks/index.ts";
import {
  chatVisits,
  createS3PhotoStorage,
  createVisits,
  type PhotoStorage,
  planLinks,
  taskResults,
  teamVisits,
} from "./modules/visits/index.ts";

export interface ServiceOptions {
  /** Clock of every module; the real one unless an operator tool moves it. */
  now?: (() => Date) | undefined;
  /**
   * Projects of the daily plan expansion (`plans.expandAll`, ADR-0039 п. 6); every live project
   * unless a tool limits it to its own.
   */
  liveProjects?: ((projects: LiveProject[]) => LiveProject[]) | undefined;
  /** Sentry of the server: a refused key of the assistant is an alert (ADR-0122 п. 11). */
  errors?: ErrorReporter | undefined;
}

type LiveProject = { id: string; tenantId: string; timezone: string };

export type Services = Omit<AppDeps, "logger" | "errors" | "accessLog"> & {
  /** The sfa_app pool of the modules, with the access log of Platform admin (ADR-0085). */
  db: AppDatabase;
  accessLog: AccessLog;
  authDb: AuthDatabase;
  photoStorage: PhotoStorage | undefined;
  /** Closes both database pools. */
  close(): Promise<void>;
};

export function createServices(
  config: AppConfig,
  logger: FastifyBaseLogger,
  options: ServiceOptions = {},
): Services {
  const now = options.now === undefined ? {} : { now: options.now };
  const appDb = createAppDatabase(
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
    ...now,
  });
  // Every module gets the pool through the access log: no way around the journal (ADR-0085).
  const accessLog = createAccessLog({ appDb, platformDb: authDb, auth });
  const db = accessLog.appDb;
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
    ...now,
  });
  const only = options.liveProjects;
  const plans = createPlans({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    people: only
      ? { ...lookup, liveProjects: async () => only(await lookup.liveProjects()) }
      : lookup,
    outlets: planOutlets,
    configs: configDocuments,
    links: planLinks,
    ...now,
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
    orders: visitOrders,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    people: lookup,
    org: orgStructure,
    configs: configDocuments,
    storage: photoStorage,
    ...now,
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
    ...now,
  });
  const orders = createOrders({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    catalog: orderCatalog,
    settings: projectSettings,
    outlets: visitOutlets,
    plans: syncPlans,
    configs: configDocuments,
    accessLog,
    org: orgStructure,
    connectorKeys: config.connectorSecretKey ? { current: config.connectorSecretKey } : undefined,
    ...now,
  });
  const reports = createReports({
    appDb: db,
    orders: orders.exports,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    configs: configDocuments,
    attributes: reportAttributes,
    settings: projectSettings,
    sync: syncState,
    storage: photoStorage,
    ...now,
  });
  const chat = createChat({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    settings: projectSettings,
    outlets: visitOutlets,
    tasks: visitTasks,
    visits: chatVisits,
    storage: photoStorage,
    ...now,
  });
  const location = createLocation({
    appDb: db,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    settings: projectSettings,
    ...now,
  });
  // ADR-0069 п. 4: the minimum from `app_release` (sfa_platform), `MIN_APP_VERSION` its floor.
  const releases = createReleases({
    db: authDb,
    auth,
    accounts: auth.accounts,
    projects: projectNameDirectory,
    minAppVersion: config.minAppVersion,
    onVersionsError: (err) => logger.warn({ err }, "app versions not read: the last known stay"),
  });
  const assistant = createAssistant({
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    claude: config.assistant.apiKey
      ? { apiKey: config.assistant.apiKey, model: config.assistant.model }
      : undefined,
    limits: config.assistant.limits,
    onError: (err) => options.errors?.captureJobError(err, { job: "assistant.answer" }),
    ...now,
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
    orders: syncOrders,
    minAppVersion: async () => (await releases.versions()).min,
    ...now,
  });
  return {
    db,
    authDb,
    photoStorage,
    auth,
    accessLog,
    projects,
    catalog,
    config: visitConfig,
    visits,
    sync,
    plans,
    tasks,
    reports,
    chat,
    location,
    orders,
    releases,
    assistant,
    async close() {
      await Promise.all([db.close(), authDb.close()]);
    },
  };
}
