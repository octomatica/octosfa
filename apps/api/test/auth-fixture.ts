// A migrated database with one user per role, the API built on it with a movable clock, and a
// log sink (integration tests of `auth` and `projects`).
import { randomBytes } from "node:crypto";
import { type ConnectorSecretKeys, createAppDatabase } from "@sfa/db";
import { z } from "zod";
import { type App, buildApp, SURFACES } from "../src/app.ts";
import type { ErrorReporter } from "../src/errors.ts";
import { createLogger } from "../src/logger.ts";
import { type AccessLog, createAccessLog } from "../src/modules/access-log/index.ts";
import {
  type AssistantLimits,
  type AssistantProvider,
  createAssistant,
} from "../src/modules/assistant/index.ts";
import {
  type AccountAccess,
  type Auth,
  type AuthDatabase,
  createAuth,
  currentUser,
  hashPassword,
  type LoginLimits,
  openAuthDatabase,
} from "../src/modules/auth/index.ts";
import {
  type CatalogAccess,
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
} from "../src/modules/catalog/index.ts";
import { type Chat, createChat, type RealtimeOptions } from "../src/modules/chat/index.ts";
import { configDocuments, createConfig } from "../src/modules/config/index.ts";
import { createLocation } from "../src/modules/location/index.ts";
import {
  type ConnectorLimits,
  createOrders,
  syncOrders,
  visitOrders,
} from "../src/modules/orders/index.ts";
import {
  createPlans,
  type Plans,
  planTemplates,
  syncPlans,
  visitPlans,
} from "../src/modules/plans/index.ts";
import {
  createProjects,
  orgStructure,
  type ProjectAccess,
  projectDirectory,
  projectLookup,
  projectNameDirectory,
  projectSettings,
} from "../src/modules/projects/index.ts";
import { createReleases } from "../src/modules/releases/index.ts";
import {
  createReports,
  type ReportsOptions,
  syncLastPrices,
} from "../src/modules/reports/index.ts";
import { createSync, syncState } from "../src/modules/sync/index.ts";
import { createTasks, syncTasks, visitTasks } from "../src/modules/tasks/index.ts";
import {
  chatVisits,
  createVisits,
  type PhotoStorage,
  planLinks,
  taskResults,
  teamVisits,
  type Visits,
} from "../src/modules/visits/index.ts";
import { migratedDatabase, query, type TestDatabase } from "./db.ts";
import { LogSink } from "./log-sink.ts";
import { testSecret } from "./secrets.ts";

export const PASSWORD = testSecret("pw");
/** Key of webhook secrets of the test API (ADR-0134); the worker would hold the same. */
export const CONNECTOR_TEST_KEYS: ConnectorSecretKeys = { current: randomBytes(32) };

export const IDS = {
  tenant: "0a000000-0000-4000-8000-000000000001",
  project: "0a000000-0000-4000-8000-000000000002",
  otherProject: "0a000000-0000-4000-8000-000000000012",
};

/** One account per role of RFC-0, all with PASSWORD. */
export const USERS = {
  platformAdmin: { id: "0c000000-0000-4000-8000-000000000001", email: "admin@example.test" },
  projectAdmin: { id: "0c000000-0000-4000-8000-000000000002", email: "pa@example.test" },
  observer: { id: "0c000000-0000-4000-8000-000000000003", email: "observer@example.test" },
  supervisor: { id: "0c000000-0000-4000-8000-000000000004", email: "sup@example.test" },
  fieldWorker: { id: "0c000000-0000-4000-8000-000000000005", email: "Anna.Field@example.test" },
  /** Field worker in two projects: breaks the RFC-0 rule, cannot sign in to mobile. */
  twoProjects: { id: "0c000000-0000-4000-8000-000000000006", email: "two@example.test" },
  /** No password set. */
  noPassword: { id: "0c000000-0000-4000-8000-000000000007", email: "nopw@example.test" },
} as const;

export const DEVICE = {
  device_id: "a1b2c3d4-install-1",
  model: "Samsung Galaxy A15",
  os_version: "Android 14",
  app_version: "0.1.0",
};

async function seed(db: TestDatabase): Promise<void> {
  const hash = await hashPassword(PASSWORD);
  await query(db.ownerUrl, "INSERT INTO tenant (id, name) VALUES ($1, 'Demo')", [IDS.tenant]);
  await query(
    db.ownerUrl,
    `INSERT INTO project (id, tenant_id, name, timezone)
     VALUES ($2, $1, 'Demo Merch', 'Europe/Warsaw'), ($3, $1, 'Demo Audit', 'Europe/Warsaw')`,
    [IDS.tenant, IDS.project, IDS.otherProject],
  );
  for (const [key, u] of Object.entries(USERS)) {
    await query(
      db.ownerUrl,
      `INSERT INTO "user" (id, email, name, is_platform_admin, password_hash)
       VALUES ($1, $2, $3, $4, $5)`,
      [u.id, u.email, key, key === "platformAdmin", key === "noPassword" ? null : hash],
    );
  }
  const memberships: [string, string, string][] = [
    [USERS.projectAdmin.id, IDS.project, "project_admin"],
    [USERS.observer.id, IDS.project, "observer"],
    [USERS.supervisor.id, IDS.project, "supervisor"],
    [USERS.fieldWorker.id, IDS.project, "field_worker"],
    [USERS.twoProjects.id, IDS.project, "field_worker"],
    [USERS.twoProjects.id, IDS.otherProject, "field_worker"],
    [USERS.noPassword.id, IDS.project, "field_worker"],
  ];
  for (const [userId, projectId, role] of memberships) {
    await query(
      db.ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, $4)`,
      [IDS.tenant, projectId, userId, role],
    );
  }
}

export interface Harness {
  app: App;
  /** Read side of `visits` (task 1.11) on the same database. */
  visits: Visits;
  /** The visit plan (task 3.2): `expandAll` runs the daily expansion on the API clock. */
  plans: Plans;
  db: TestDatabase;
  sink: LogSink;
  /** Deactivation and device revocation of `auth` (ADR-0038) on the API clock. */
  accounts: AccountAccess;
  /** Copies of local database keys (ADR-0042): `deleteExpired` is the hourly retention. */
  dbKeys: Auth["dbKeys"];
  /** The journal of Platform admin access (ADR-0085): `deleteExpired` is the daily cleanup. */
  accessLog: AccessLog;
  /** Moves the clock of the API (token expiry, rate-limit windows). */
  advance(seconds: number): void;
  /** The clock of the API. */
  now(): Date;
  /** Key of the access tokens of this API: operator tokens (ADR-0077) are signed with it. */
  jwtSecret: string;
  /** The messenger of `app`: its open WebSocket connections. */
  chat: Chat;
  /** Another instance of the API on the same database (the messenger across instances, ADR-0103). */
  instance(): Promise<App>;
  close(): Promise<void>;
}

/** Route that only a signed-in admin user reaches: echoes the user. */
export const PROBE = `${SURFACES.admin.prefix}/probe/me`;
/** Route that only a Platform admin reaches (stands in for "create tenant", task 0.10). */
export const PLATFORM_PROBE = `${SURFACES.admin.prefix}/probe/platform`;
export const MOBILE_PROBE = `${SURFACES.mobile.prefix}/probe/me`;
/** Mobile route guarded like the outbox routes: takes the outbox-only token too (ADR-0038). */
export const MOBILE_OUTBOX_PROBE = `${SURFACES.mobile.prefix}/probe/outbox`;
/** Routes failing with a server error whose message names the user's email (task 0.11). */
export const MOBILE_FAIL = `${SURFACES.mobile.prefix}/probe/fail`;
export const ADMIN_PROJECT_FAIL = `${SURFACES.admin.prefix}/probe/projects/:projectId/fail`;

export async function harness(
  limits: LoginLimits = { perEmail: 5, perIp: 50, windowSeconds: 900 },
  options: {
    access?: ProjectAccess;
    /** Rules of `catalog`; tests replace them to check RLS alone. */
    catalogAccess?: CatalogAccess;
    seed?: (db: TestDatabase) => Promise<void>;
    errors?: ErrorReporter;
    /** ADR-0014 retry window; the production default unless a test says otherwise. */
    refreshRetryWindowSeconds?: number;
    /** Photo storage of `visits`; unset — not configured. */
    storage?: PhotoStorage;
    /** Start of the API clock; 2026-10-15T08:00:00Z unless a test needs real time (storage). */
    start?: Date;
    /** `DB_KEY_SECRET` (ADR-0042); random unless a test sets it, null — not configured. */
    dbKeySecret?: Buffer | null;
    /** `MIN_APP_VERSION` (ADR-0044); unset — no minimum. */
    minAppVersion?: string;
    /** Replaces the outdated devices of a publication (ADR-0044 п. 6), e.g. with a failure. */
    outdatedDevices?: AccountAccess["outdatedDevices"];
    /** RFC-5 limits of `reports` (ADR-0065 п. 8); production values unless a test sets them. */
    reportLimits?: ReportsOptions["limits"];
    /** Heartbeat and timeouts of the messenger WebSocket (ADR-0103); the clock is the API's. */
    realtime?: RealtimeOptions;
    /** The model of the help assistant (ADR-0122); unset — the assistant is off. */
    assistant?: AssistantProvider;
    /** Its limits; production values unless a test sets them. */
    assistantLimits?: AssistantLimits;
    /** The wait for the next event of the model (ADR-0122 п. 11). */
    assistantIdleMs?: number;
    /** Requests per API key of a connector (ADR-0133 п. 6); 60 a minute unless a test sets it. */
    connectorLimits?: ConnectorLimits;
    /** Key of webhook secrets (ADR-0134); a fixed test key unless set, `null` — not configured. */
    connectorKeys?: ConnectorSecretKeys | null;
  } = {},
): Promise<Harness> {
  const db = await migratedDatabase();
  await seed(db);
  await options.seed?.(db);
  let now = options.start ?? new Date("2026-10-15T08:00:00Z");
  const jwtSecret = testSecret("jwt");
  const authDb: AuthDatabase = openAuthDatabase(db.platformUrl);
  const rawAppDb = createAppDatabase(db.appUrl);
  const auth = createAuth({
    db: authDb,
    jwtSecret,
    loginLimits: limits,
    refreshRetryWindowSeconds: options.refreshRetryWindowSeconds ?? 86_400,
    now: () => now,
    projects: projectDirectory,
    dbKeySecret:
      options.dbKeySecret === null ? undefined : (options.dbKeySecret ?? randomBytes(32)),
  });
  const accessLog = createAccessLog({
    appDb: rawAppDb,
    platformDb: authDb,
    auth,
  });
  const appDb = accessLog.appDb;
  const projects = createProjects({
    appDb,
    platformDb: authDb,
    auth,
    access: options.access,
    files: importFiles,
  });
  const lookup = projectLookup(appDb, authDb);
  const catalog = createCatalog({
    appDb,
    projects: lookup,
    auth,
    access: options.catalogAccess,
  });
  const config = createConfig({
    appDb,
    auth: options.outdatedDevices
      ? {
          ...auth,
          accounts: Object.assign(Object.create(auth.accounts), {
            outdatedDevices: options.outdatedDevices,
          }),
        }
      : auth,
    projects,
    catalog: configCatalog,
    plans: planTemplates,
    now: () => now,
  });
  const plans = createPlans({
    appDb,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    people: lookup,
    outlets: planOutlets,
    configs: configDocuments,
    links: planLinks,
    now: () => now,
  });
  const visits = createVisits({
    appDb,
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
    storage: options.storage,
    now: () => now,
  });
  const tasks = createTasks({
    appDb: appDb,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    outlets: visitOutlets,
    targets: taskOutlets,
    results: taskResults,
    settings: projectSettings,
    storage: options.storage,
    now: () => now,
  });
  const releases = createReleases({
    db: authDb,
    auth,
    accounts: auth.accounts,
    projects: projectNameDirectory,
    minAppVersion: options.minAppVersion,
    nowMs: () => now.getTime(),
  });
  const sync = createSync({
    appDb,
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
    now: () => now,
  });
  const orders = createOrders({
    appDb,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    catalog: orderCatalog,
    settings: projectSettings,
    outlets: visitOutlets,
    plans: syncPlans,
    configs: configDocuments,
    accessLog,
    connectorLimits: options.connectorLimits,
    org: orgStructure,
    connectorKeys:
      options.connectorKeys === null ? undefined : (options.connectorKeys ?? CONNECTOR_TEST_KEYS),
    now: () => now,
  });
  const reports = createReports({
    appDb,
    orders: orders.exports,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    configs: configDocuments,
    attributes: reportAttributes,
    settings: projectSettings,
    sync: syncState,
    storage: options.storage,
    now: () => now,
    ...(options.reportLimits === undefined ? {} : { limits: options.reportLimits }),
  });
  const newChat = () =>
    createChat({
      appDb,
      auth,
      adminScope: (user, projectId) => projects.adminScope(user, projectId),
      org: orgStructure,
      settings: projectSettings,
      outlets: visitOutlets,
      tasks: visitTasks,
      visits: chatVisits,
      realtime: { now: () => now, ...options.realtime },
      storage: options.storage,
      now: () => now,
    });
  const assistant = createAssistant({
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    provider: options.assistant,
    limits: options.assistantLimits ?? { userDaily: 50, clientMonthly: 3000 },
    idleMs: options.assistantIdleMs,
    onError: (err) => options.errors?.captureJobError(err, { job: "assistant.answer" }),
    now: () => now,
  });
  const location = createLocation({
    appDb,
    auth,
    adminScope: (user, projectId) => projects.adminScope(user, projectId),
    org: orgStructure,
    settings: projectSettings,
    now: () => now,
  });
  const sink = new LogSink();
  /** The API over the same modules; each has its own `chat`, as each process has its own sockets. */
  const build = (chat: Chat) =>
    buildApp(
      {
        db: { ping: async () => {} },
        logger: createLogger("debug", sink),
        auth,
        accessLog,
        projects,
        catalog,
        config,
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
        errors: options.errors,
      },
      { adminOrigin: "https://admin.example.test" },
    );
  const chat = newChat();
  const app = await build(chat);
  const others: App[] = [];
  const Me = z.object({ id: z.string(), is_platform_admin: z.boolean() });
  const me = (request: Parameters<typeof currentUser>[0]) => {
    const user = currentUser(request);
    return { id: user.id, is_platform_admin: user.isPlatformAdmin };
  };
  app.get(PROBE, { preHandler: auth.guard("admin"), schema: { response: { 200: Me } } }, me);
  app.get(
    PLATFORM_PROBE,
    { preHandler: auth.guard("admin", { platformAdmin: true }), schema: { response: { 200: Me } } },
    me,
  );
  app.get(
    MOBILE_PROBE,
    { preHandler: auth.guard("mobile"), schema: { response: { 200: Me } } },
    me,
  );
  app.get(
    MOBILE_OUTBOX_PROBE,
    { preHandler: auth.guard("mobile", { outbox: true }), schema: { response: { 200: Me } } },
    me,
  );
  const fail = (request: Parameters<typeof currentUser>[0]) => {
    throw new Error(`lookup failed for ${currentUser(request).id}: ${USERS.fieldWorker.email}`);
  };
  app.get(MOBILE_FAIL, { preHandler: auth.guard("mobile") }, fail);
  app.get(ADMIN_PROJECT_FAIL, { preHandler: auth.guard("admin") }, fail);
  await app.ready();
  return {
    app,
    visits,
    plans,
    db,
    sink,
    accounts: auth.accounts,
    dbKeys: auth.dbKeys,
    accessLog,
    advance(seconds) {
      now = new Date(now.getTime() + seconds * 1000);
    },
    now: () => now,
    jwtSecret,
    chat,
    async instance() {
      const other = await build(newChat());
      await other.ready();
      others.push(other);
      return other;
    },
    async close() {
      await Promise.all(others.map((o) => o.close()));
      await app.close();
      await Promise.all([authDb.close(), appDb.close()]);
    },
  };
}
