// The stack of the e2e run: Postgres, MinIO (photos), Valkey and the API image (apps/api/Dockerfile)
// in containers on one network, as in environments: the image runs both the API and the mart worker
// (apps/worker, task 5.14), so a visit sent through the API reaches the reports. The admin itself is
// served by `webServer` of the config. The image also runs the migrations and the operator command
// that gives accounts their passwords. The help assistant answers through a fake Claude API
// (`fake-anthropic.mjs`), never the real one.
// Image: E2E_API_IMAGE (CI builds it once); unset — built here from the working tree.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PostgreSqlContainer } from "@testcontainers/postgresql";
import pg from "pg";
import { GenericContainer, Network, Wait } from "testcontainers";
import { ADMIN_URL, API_PORT, MINIO, MINIO_PORT, PASSWORD, USERS } from "./env";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const LOG_DIR = fileURLToPath(new URL("../test-results", import.meta.url));

/** Test-only passwords of the database roles. */
const OWNER_PASSWORD = "e2e-owner-password";
const ROLE_PASSWORD = "e2e-role-password";
/** Postgres as the API containers see it on the run's network. */
const DB_HOST = "postgres";
/** Same image as infra/compose.yaml (official MinIO images are not pullable, infra/CLAUDE.md). */
const MINIO_IMAGE = "bitnamilegacy/minio:2025.7.23-debian-12-r3";
/** Same image as infra/compose.yaml and infra/staging/compose.yaml. */
const VALKEY_IMAGE = "valkey/valkey:8.1.10-alpine";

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

const inNetwork = (user: string, password: string) =>
  `postgres://${user}:${password}@${DB_HOST}:5432/sfa`;

/** Runs `docker …args`; fails with its output. */
function docker(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (d) => (output += d));
    child.stderr.on("data", (d) => (output += d));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`docker ${args[0]} exited ${code}:\n${output}`)),
    );
  });
}

async function apiImage(): Promise<string> {
  const given = process.env.E2E_API_IMAGE;
  if (given) return given;
  const tag = "octosfa-api:e2e";
  await docker(["build", "-f", `${ROOT}apps/api/Dockerfile`, "-t", tag, ROOT]);
  return tag;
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

export default async function globalSetup() {
  const image = await apiImage();
  const network = await new Network().start();
  // One-off command of the API image on the run's network (migrations, operator commands).
  const runOnce = (env: Record<string, string>, command: string[]) =>
    docker([
      "run",
      "--rm",
      `--network=${network.getName()}`,
      ...Object.entries(env).flatMap(([k, v]) => ["-e", `${k}=${v}`]),
      image,
      ...command,
    ]);

  // Same version as infra/compose.yaml and infra/staging/compose.yaml.
  const container = await new PostgreSqlContainer("postgres:16.10-alpine")
    .withNetwork(network)
    .withNetworkAliases(DB_HOST)
    .start();
  // Bitnami creates MINIO_DEFAULT_BUCKETS during its setup run, then restarts MinIO: the final
  // start logs "** Starting MinIO **".
  const minio = await new GenericContainer(MINIO_IMAGE)
    .withNetwork(network)
    .withNetworkAliases("minio")
    .withEnvironment({
      MINIO_ROOT_USER: MINIO.user,
      MINIO_ROOT_PASSWORD: MINIO.password,
      MINIO_DEFAULT_BUCKETS: MINIO.bucket,
    })
    .withExposedPorts({ container: 9000, host: MINIO_PORT })
    .withWaitStrategy(
      Wait.forAll([
        Wait.forLogMessage(/\*\* Starting MinIO \*\*/),
        Wait.forHttp("/minio/health/ready", 9000).forStatusCode(200),
      ]),
    )
    .withStartupTimeout(120_000)
    .start();
  // The BullMQ queues of the worker (thumbnails, ADR-0067).
  const valkey = await new GenericContainer(VALKEY_IMAGE)
    .withNetwork(network)
    .withNetworkAliases("valkey")
    .withWaitStrategy(Wait.forLogMessage(/Ready to accept connections/))
    .start();
  const stopDb = async () => {
    await valkey.stop();
    await minio.stop();
    await container.stop();
    await network.stop();
  };
  try {
    const superuser = container.getConnectionUri();
    // Schema owner as in environments (ADR-0007): no superuser, BYPASSRLS.
    await sql(superuser, [
      [
        `CREATE ROLE sfa_owner LOGIN NOSUPERUSER BYPASSRLS CREATEROLE NOCREATEDB PASSWORD '${OWNER_PASSWORD}'`,
      ],
      ["CREATE DATABASE sfa OWNER sfa_owner"],
    ]);
    const owner = withUser(superuser, "sfa_owner", OWNER_PASSWORD);
    // For specs that write straight into tables (visits.spec.ts: a config version without a catalog).
    process.env.E2E_OWNER_DATABASE_URL = owner;
    await runOnce(
      {
        DATABASE_URL: inNetwork("sfa_owner", OWNER_PASSWORD),
        SFA_APP_DB_PASSWORD: ROLE_PASSWORD,
        SFA_PLATFORM_DB_PASSWORD: ROLE_PASSWORD,
      },
      ["node", "packages/db/scripts/migrate.ts"],
    );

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
      await runOnce(
        { DATABASE_URL_PLATFORM: inNetwork("sfa_platform", ROLE_PASSWORD), NEW_PASSWORD: PASSWORD },
        ["node", "apps/api/scripts/reset-password.ts", email],
      );
    }

    mkdirSync(LOG_DIR, { recursive: true });
    const log = createWriteStream(`${LOG_DIR}/api.log`);
    const storage = {
      S3_BUCKET_PHOTOS: MINIO.bucket,
      S3_ACCESS_KEY_ID: MINIO.user,
      S3_SECRET_ACCESS_KEY: MINIO.password,
      S3_ENDPOINT: "http://minio:9000",
      S3_FORCE_PATH_STYLE: "true",
    };
    // The fake provider of the assistant (ADR-0122 п. 9), in the API image: it has Node.
    const anthropic = await new GenericContainer(image)
      .withNetwork(network)
      .withNetworkAliases("anthropic")
      .withCopyFilesToContainer([
        {
          source: fileURLToPath(new URL("./fake-anthropic.mjs", import.meta.url)),
          target: "/app/fake-anthropic.mjs",
        },
      ])
      .withCommand(["node", "/app/fake-anthropic.mjs"])
      .withWaitStrategy(Wait.forLogMessage(/fake anthropic listening/))
      .start();
    const api = await new GenericContainer(image)
      .withNetwork(network)
      .withEnvironment({
        DATABASE_URL_APP: inNetwork("sfa_app", ROLE_PASSWORD),
        DATABASE_URL_PLATFORM: inNetwork("sfa_platform", ROLE_PASSWORD),
        JWT_SECRET: "e2e-only-jwt-secret-0123456789abcdef",
        ADMIN_ORIGIN: ADMIN_URL,
        LOGIN_LIMIT_PER_EMAIL: "50",
        LOGIN_LIMIT_PER_IP: "500",
        // The SDK of the assistant reads its address from the environment.
        ANTHROPIC_API_KEY: "e2e-fake-key",
        ANTHROPIC_BASE_URL: "http://anthropic:8080",
        // Webhook secrets of the order connector (O.8, ADR-0134): 32 bytes, e2e only.
        CONNECTOR_SECRET_KEY: Buffer.from("e2e-only-connector-secret-key-32").toString("base64"),
        ...storage,
        LOG_LEVEL: "info",
      })
      // A fixed host port: the admin build of `webServer` is pointed at it before this runs.
      .withExposedPorts({ container: 3000, host: API_PORT })
      .withLogConsumer((stream) => stream.pipe(log))
      .withWaitStrategy(Wait.forHttp("/health", 3000).forStatusCode(200))
      .withStartupTimeout(60_000)
      .start();
    // The mart worker as on staging (infra/staging/compose.yaml): `sfa_app` only, the default poll
    // of 5 s, thumbnails in Valkey. Specs that write the marts straight into `rpt` stay as they are:
    // the worker replaces only the rows of the events it gets (ADR-0062 п. 8). Retention runs every
    // minute instead of hourly, so a photo past its term goes within a spec (retention.spec.ts).
    const workerLog = createWriteStream(`${LOG_DIR}/worker.log`);
    const worker = await new GenericContainer(image)
      .withNetwork(network)
      .withEnvironment({
        DATABASE_URL_APP: inNetwork("sfa_app", ROLE_PASSWORD),
        REDIS_URL: "redis://valkey:6379",
        RETENTION_INTERVAL_MINUTES: "1",
        ...storage,
        LOG_LEVEL: "info",
      })
      .withCommand(["node", "apps/worker/bin/worker.ts"])
      .withLogConsumer((stream) => stream.pipe(workerLog))
      .withWaitStrategy(Wait.forLogMessage(/worker started/))
      .withStartupTimeout(60_000)
      .start();
    return async () => {
      await worker.stop();
      await api.stop();
      await anthropic.stop();
      await stopDb();
    };
  } catch (err) {
    await stopDb();
    throw new Error(
      `e2e stack did not start (logs: test-results/api.log, test-results/worker.log): ${err}`,
    );
  }
}
