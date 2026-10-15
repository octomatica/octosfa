// S0-A1 (against a real Postgres in Testcontainers) and S0-A5 (startup with a broken environment).
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { LogSink } from "../test/log-sink.ts";
import { start } from "./main.ts";

describe("health-check against Postgres", () => {
  let pg: StartedPostgreSqlContainer;
  beforeAll(async () => {
    // Same major version as infra/compose.yaml.
    pg = await new PostgreSqlContainer("postgres:16.10-alpine").start();
  }, 120_000);
  afterAll(async () => {
    await pg?.stop();
  });

  test("200 while Postgres is up, 503 once it is gone", async () => {
    const sink = new LogSink();
    const running = await start(
      { DATABASE_URL_APP: pg.getConnectionUri(), HOST: "127.0.0.1", PORT: "0" },
      sink,
    );
    if (!running) throw new Error("API did not start");
    try {
      const address = running.app.addresses()[0];
      const url = `http://127.0.0.1:${address?.port}/health`;

      const up = await fetch(url);
      expect(up.status).toBe(200);
      expect(up.headers.get("x-request-id")).toBeTruthy();

      await pg.stop();
      const down = await fetch(url);
      expect(down.status).toBe(503);
      expect(await down.json()).toEqual({
        status: "unavailable",
        checks: { database: "unavailable" },
      });
    } finally {
      await running.stop();
    }
  }, 60_000);
});

describe("startup with an invalid environment", () => {
  const secret = "secret-in-env";

  test("does not start, logs the missing variable as JSON", async () => {
    const sink = new LogSink();
    const running = await start({ PORT: "3000", SFA_PLATFORM_DB_PASSWORD: secret }, sink);
    expect(running).toBeUndefined();
    expect(sink.lines).toHaveLength(1);
    expect(sink.lines[0]).toMatchObject({
      level: 60,
      msg: "invalid configuration",
      problems: ["DATABASE_URL_APP is not set"],
    });
  });

  test("a busy port fails the start (the database pool is closed, nothing keeps running)", async () => {
    // The pool is lazy: nothing connects to this URL before listen() fails.
    const env = { DATABASE_URL_APP: "postgres://sfa_app:x@127.0.0.1:1/sfa", HOST: "127.0.0.1" };
    const first = await start({ ...env, PORT: "0" }, new LogSink());
    if (!first) throw new Error("API did not start");
    try {
      const port = String(first.app.addresses()[0]?.port);
      await expect(start({ ...env, PORT: port }, new LogSink())).rejects.toThrow(/EADDRINUSE/);
    } finally {
      await first.stop();
    }
  });

  test("the process exits with a non-zero code and prints no secret values", async () => {
    const server = fileURLToPath(new URL("../bin/server.ts", import.meta.url));
    const run = promisify(execFile)(process.execPath, [server], {
      env: { PATH: process.env.PATH, DATABASE_URL_APP: `mysql://root:${secret}@db/sfa` },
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
