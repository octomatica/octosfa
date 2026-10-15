// The stack of the e2e run: Postgres in a container (Testcontainers), migrated and seeded, and the
// API (apps/api) as a process against it. The admin itself is served by `webServer` of the config.
// Accounts get their passwords through the operator command of the API, like in an environment.
import { type ChildProcess, spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { ADMIN_URL, API_PORT, API_URL, PASSWORD, USERS } from "./env";

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const LOG_DIR = fileURLToPath(new URL("../test-results", import.meta.url));

/** Test-only passwords of the database roles. */
const OWNER_PASSWORD = "e2e-owner-password";
const ROLE_PASSWORD = "e2e-role-password";

const TENANT = "0e000000-0000-4000-8000-000000000001";
const RETAIL = "0e000000-0000-4000-8000-000000000002";
const AUDIT = "0e000000-0000-4000-8000-000000000003";

function withUser(url: string, user: string, password: string, database = "sfa"): string {
  const u = new URL(url);
  u.username = user;
  u.password = password;
  u.pathname = `/${database}`;
  return u.toString();
}

/** Runs `node <script> …args` of the repository; fails with its output. */
function run(script: string, args: string[], env: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [repo(script), ...args], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${script} exited ${code}:\n${output}`)),
    );
  });
}

async function sql(url: string, statements: [string, unknown[]?][]): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    for (const [text, params] of statements) await client.query(text, params);
  } finally {
    await client.end();
  }
}

async function waitForHealth(api: ChildProcess): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (api.exitCode !== null)
      throw new Error(`API exited ${api.exitCode}, see test-results/api.log`);
    try {
      if ((await fetch(`${API_URL}/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("API did not become healthy, see test-results/api.log");
}

export default async function globalSetup() {
  // Same version as infra/compose.yaml.
  const container = await new PostgreSqlContainer("postgres:16.10-alpine").start();
  const superuser = container.getConnectionUri();
  // Schema owner as in environments (ADR-0007): no superuser, BYPASSRLS.
  await sql(superuser, [
    [
      `CREATE ROLE sfa_owner LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '${OWNER_PASSWORD}'`,
    ],
    ["CREATE DATABASE sfa OWNER sfa_owner"],
  ]);
  const owner = withUser(superuser, "sfa_owner", OWNER_PASSWORD);
  const platform = withUser(superuser, "sfa_platform", ROLE_PASSWORD);
  await run("packages/db/scripts/migrate.ts", [], {
    DATABASE_URL: owner,
    SFA_APP_DB_PASSWORD: ROLE_PASSWORD,
    SFA_PLATFORM_DB_PASSWORD: ROLE_PASSWORD,
  });

  // A client with two projects; each member sees only their own project (S0-W3).
  const user = (email: string, admin = false): [string, unknown[]] => [
    `INSERT INTO "user" (email, name, is_platform_admin) VALUES ($1, $1, $2)`,
    [email, admin],
  ];
  const member = (email: string, project: string, role: string): [string, unknown[]] => [
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     SELECT $1, $2, id, $4 FROM "user" WHERE email = $3`,
    [TENANT, project, email, role],
  ];
  await sql(owner, [
    ["INSERT INTO tenant (id, name) VALUES ($1, 'Acme')", [TENANT]],
    [
      `INSERT INTO project (id, tenant_id, name, timezone)
       VALUES ($2, $1, 'Acme Retail', 'Europe/Warsaw'), ($3, $1, 'Acme Audit', 'Europe/Berlin')`,
      [TENANT, RETAIL, AUDIT],
    ],
    user(USERS.platformAdmin, true),
    user(USERS.projectAdmin),
    user(USERS.observer),
    user(USERS.supervisor),
    user(USERS.fieldWorker),
    member(USERS.projectAdmin, RETAIL, "project_admin"),
    member(USERS.observer, RETAIL, "observer"),
    member(USERS.supervisor, AUDIT, "supervisor"),
    member(USERS.fieldWorker, RETAIL, "field_worker"),
  ]);
  for (const email of Object.values(USERS)) {
    await run("apps/api/scripts/reset-password.ts", [email], {
      DATABASE_URL_PLATFORM: platform,
      NEW_PASSWORD: PASSWORD,
    });
  }

  mkdirSync(LOG_DIR, { recursive: true });
  const log = createWriteStream(`${LOG_DIR}/api.log`);
  const api = spawn(process.execPath, [repo("apps/api/bin/server.ts")], {
    env: {
      ...process.env,
      DATABASE_URL_APP: withUser(superuser, "sfa_app", ROLE_PASSWORD),
      DATABASE_URL_PLATFORM: platform,
      JWT_SECRET: "e2e-only-jwt-secret-0123456789abcdef",
      ADMIN_ORIGIN: ADMIN_URL,
      LOGIN_LIMIT_PER_EMAIL: "50",
      LOGIN_LIMIT_PER_IP: "500",
      HOST: "127.0.0.1",
      PORT: String(API_PORT),
      LOG_LEVEL: "info",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  api.stdout?.pipe(log);
  api.stderr?.pipe(log);
  const stop = async () => {
    // The API may have exited on its own already: then there is no `exit` event left to wait for.
    if (api.exitCode === null && api.signalCode === null) {
      const exited = new Promise((r) => api.once("exit", r));
      api.kill("SIGTERM");
      await exited;
    }
    await container.stop();
  };
  try {
    await waitForHealth(api);
  } catch (err) {
    await stop();
    throw err;
  }
  return stop;
}
