// S0-A1 (against a real Postgres in Testcontainers) and S0-A5 (startup with a broken environment).
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { startContainer } from "@sfa/db/testing";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { getContainerRuntimeClient } from "testcontainers";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { LogSink } from "../test/log-sink.ts";
import { testSecret } from "../test/secrets.ts";
import { start } from "./main.ts";

const JWT_SECRET = testSecret("jwt");

describe("health-check against Postgres", () => {
  let pg: StartedPostgreSqlContainer;
  beforeAll(async () => {
    // Same major version as infra/compose.yaml.
    pg = await startContainer(() => new PostgreSqlContainer("postgres:16.10-alpine").start());
  }, 120_000);
  afterAll(async () => {
    await pg?.stop();
  });

  test("200 while Postgres is up, 503 while it hangs or is gone", async () => {
    const sink = new LogSink();
    const running = await start(
      {
        DATABASE_URL_APP: pg.getConnectionUri(),
        DATABASE_URL_PLATFORM: pg.getConnectionUri(),
        JWT_SECRET: JWT_SECRET,
        HOST: "127.0.0.1",
        PORT: "0",
      },
      sink,
    );
    if (!running) throw new Error("API did not start");
    try {
      const address = running.app.addresses()[0];
      const url = `http://127.0.0.1:${address?.port}/health`;

      const up = await fetch(url);
      expect(up.status).toBe(200);
      expect(up.headers.get("x-request-id")).toBeTruthy();

      // Frozen server: the pooled connection stays open but nothing answers.
      const docker = (await getContainerRuntimeClient()).container.getById(pg.getId());
      await docker.pause();
      const startedAt = Date.now();
      const hung = await fetch(url);
      await docker.unpause();
      expect(hung.status).toBe(503);
      expect(Date.now() - startedAt).toBeLessThan(5_000);
      expect((await fetch(url)).status).toBe(200);

      await pg.stop();
      const down = await fetch(url);
      expect(down.status).toBe(503);
      expect(await down.json()).toEqual({
        status: "unavailable",
        checks: { database: "unavailable" },
      });
      expect(sink.lines.map((l) => l.msg)).toContain("database connection lost");
    } finally {
      await running.stop();
    }
  }, 60_000);
});

describe("startup with an invalid environment", () => {
  const secret = "secret-in-env";

  test("does not start, logs the missing variable as JSON", async () => {
    const sink = new LogSink();
    const running = await start(
      {
        PORT: "3000",
        SFA_PLATFORM_DB_PASSWORD: secret,
        DATABASE_URL_PLATFORM: "postgres://sfa_platform:x@db/sfa",
        JWT_SECRET,
      },
      sink,
    );
    expect(running).toBeUndefined();
    expect(sink.lines).toHaveLength(1);
    expect(sink.lines[0]).toMatchObject({
      level: 60,
      msg: "invalid configuration",
      problems: ["DATABASE_URL_APP is not set"],
    });
  });

  test("a busy port: fatal log line, no running server", async () => {
    // The pool is lazy: nothing connects to this URL before listen() fails.
    const env = {
      DATABASE_URL_APP: "postgres://sfa_app:x@127.0.0.1:1/sfa",
      DATABASE_URL_PLATFORM: "postgres://sfa_platform:x@127.0.0.1:1/sfa",
      JWT_SECRET,
      HOST: "127.0.0.1",
    };
    const first = await start({ ...env, PORT: "0" }, new LogSink());
    if (!first) throw new Error("API did not start");
    try {
      const port = String(first.app.addresses()[0]?.port);
      const sink = new LogSink();
      expect(await start({ ...env, PORT: port }, sink)).toBeUndefined();
      expect(sink.lines.at(-1)).toMatchObject({
        level: 60,
        msg: "failed to start",
        err: { code: "EADDRINUSE" },
      });
    } finally {
      await first.stop();
    }
  });

  test("the process exits with a non-zero code and prints no secret values", async () => {
    const server = fileURLToPath(new URL("../bin/server.ts", import.meta.url));
    const run = promisify(execFile)(process.execPath, [server], {
      env: {
        PATH: process.env.PATH,
        DATABASE_URL_APP: `mysql://root:${secret}@db/sfa`,
        DATABASE_URL_PLATFORM: "postgres://sfa_platform:x@db/sfa",
        JWT_SECRET,
      },
    });
    const failure = await run.then(
      () => {
        throw new Error("expected a non-zero exit");
      },
      (err: { code: number; stdout: string; stderr: string }) => err,
    );
    expect(failure.code).toBe(1);
    const output = failure.stdout + failure.stderr;
    expect(output).toContain("DATABASE_URL_APP must be a postgres:// URL");
    expect(output).not.toContain(secret);
  });
});
