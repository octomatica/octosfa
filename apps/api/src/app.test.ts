// S0-A2: structured logs with request_id; secrets never reach the log.
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { LogSink } from "../test/log-sink.ts";
import { type AppDeps, buildApp, REQUEST_ID_HEADER, SURFACES } from "./app.ts";
import { createLogger } from "./logger.ts";
import { offlineModules } from "./openapi.ts";

const okDb: AppDeps["db"] = { ping: async () => {} };
const modules = offlineModules();

async function appWithProbe(sink: LogSink) {
  const app = await buildApp({ db: okDb, logger: createLogger("info", sink), ...modules });
  // Misbehaving code that logs the whole request: redaction still applies.
  app.post(
    `${SURFACES.admin.prefix}/probe`,
    { schema: { body: z.object({ login: z.string(), password: z.string() }) } },
    async (request) => {
      request.log.info({ headers: request.headers, body: request.body }, "probe");
      return { ok: true };
    },
  );
  return app;
}

test("every request gets a request_id: in each log line and in the response header", async () => {
  const sink = new LogSink();
  const app = await appWithProbe(sink);
  const res = await app.inject({
    method: "POST",
    url: `${SURFACES.admin.prefix}/probe`,
    headers: { authorization: "Bearer secret-access-token" },
    payload: { login: "anna", password: "secret-password" },
  });
  await app.close();

  expect(res.statusCode).toBe(200);
  const id = res.headers[REQUEST_ID_HEADER];
  expect(id).toMatch(/^[0-9a-f-]{36}$/);

  const requestLines = sink.lines.filter((l) => "request_id" in l);
  expect(requestLines.map((l) => l.msg)).toEqual([
    "incoming request",
    "probe",
    "request completed",
  ]);
  for (const line of requestLines) expect(line.request_id).toBe(id);

  expect(sink.text).not.toContain("secret-access-token");
  expect(sink.text).not.toContain("secret-password");
  expect(sink.text).toContain("anna");
});

test("errors carry the request_id too", async () => {
  const sink = new LogSink();
  const app = await appWithProbe(sink);
  const res = await app.inject({
    method: "POST",
    url: `${SURFACES.admin.prefix}/probe`,
    payload: { login: "anna", password: 42 },
  });
  await app.close();

  expect(res.statusCode).toBe(400);
  expect(res.headers[REQUEST_ID_HEADER]).toBeTruthy();
  expect(res.body).not.toContain("42");
});

test("a safe caller-supplied request id is kept, an unsafe one is replaced", async () => {
  const sink = new LogSink();
  const app = await buildApp({ db: okDb, logger: createLogger("info", sink), ...modules });
  const kept = await app.inject({ url: "/health", headers: { [REQUEST_ID_HEADER]: "mob-42.a_b" } });
  const replaced = await app.inject({
    url: "/health",
    headers: { [REQUEST_ID_HEADER]: 'x"\n{"level":60}' },
  });
  await app.close();

  expect(kept.headers[REQUEST_ID_HEADER]).toBe("mob-42.a_b");
  expect(replaced.headers[REQUEST_ID_HEADER]).toMatch(/^[0-9a-f-]{36}$/);
});

test("health-check: 200 when the database answers, 503 when it does not", async () => {
  const sink = new LogSink();
  let up = true;
  const db: AppDeps["db"] = {
    ping: async () => {
      if (!up) throw new Error("connect ECONNREFUSED");
    },
  };
  const app = await buildApp({ db, logger: createLogger("info", sink), ...modules });

  const ok = await app.inject({ url: "/health" });
  expect(ok.statusCode).toBe(200);
  expect(ok.json()).toEqual({ status: "ok", checks: { database: "ok" } });
  // Successful probes stay out of the log.
  expect(sink.lines).toEqual([]);

  up = false;
  const down = await app.inject({ url: "/health" });
  await app.close();
  expect(down.statusCode).toBe(503);
  expect(down.json()).toEqual({ status: "unavailable", checks: { database: "unavailable" } });
  expect(sink.lines.map((l) => l.msg)).toContain("health-check: database unavailable");
});

describe("errors", () => {
  async function appWithFailures(sink: LogSink) {
    const app = await buildApp({ db: okDb, logger: createLogger("info", sink), ...modules });
    app.get(`${SURFACES.admin.prefix}/boom`, async () => {
      throw new Error('relation "secret_table" does not exist');
    });
    app.get(`${SURFACES.admin.prefix}/teapot`, async () => {
      throw Object.assign(new Error("Brewing tea"), { statusCode: 418 });
    });
    return app;
  }

  test("a server error is logged in full but answered with a generic body", async () => {
    const sink = new LogSink();
    const app = await appWithFailures(sink);
    const res = await app.inject({ url: `${SURFACES.admin.prefix}/boom` });
    await app.close();

    expect(res.statusCode).toBe(500);
    const id = res.headers[REQUEST_ID_HEADER];
    expect(res.json()).toEqual({
      statusCode: 500,
      error: "Internal Server Error",
      message: "Internal server error",
      request_id: id,
    });
    expect(res.body).not.toContain("secret_table");
    const logged = sink.lines.find((l) => l.msg === "request failed");
    expect(logged).toMatchObject({ level: 50, request_id: id });
    expect(JSON.stringify(logged)).toContain("secret_table");
  });

  test("a failed query is logged without the values of the row (#291)", async () => {
    const sink = new LogSink();
    const app = await appWithFailures(sink);
    app.get(`${SURFACES.admin.prefix}/failed-query`, async () => {
      const params = ["anna@example.test", "Anna Field"];
      throw Object.assign(
        new Error(`Failed query: update "users" set "email" = $1, "name" = $2\nparams: ${params}`),
        { params },
      );
    });
    const res = await app.inject({ url: `${SURFACES.admin.prefix}/failed-query` });
    await app.close();

    expect(res.statusCode).toBe(500);
    const logged = sink.lines.find((l) => l.msg === "request failed");
    expect(JSON.stringify(logged)).toContain('update \\"users\\" set');
    expect(sink.text).not.toContain("anna@example.test");
    expect(sink.text).not.toContain("Anna Field");
  });

  test("a client error keeps its status and message", async () => {
    const sink = new LogSink();
    const app = await appWithFailures(sink);
    const res = await app.inject({ url: `${SURFACES.admin.prefix}/teapot` });
    await app.close();

    expect(res.statusCode).toBe(418);
    expect(res.json()).toMatchObject({ statusCode: 418, message: "Brewing tea" });
    expect(sink.lines.find((l) => l.msg === "request rejected")).toMatchObject({ level: 30 });
  });
});
