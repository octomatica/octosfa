// S0-A2: structured logs with request_id; secrets never reach the log.
import { expect, test } from "vitest";
import { z } from "zod";
import { LogSink } from "../test/log-sink.ts";
import { type AppDeps, buildApp, REQUEST_ID_HEADER, SURFACES } from "./app.ts";
import { createLogger } from "./logger.ts";

const okDb: AppDeps["db"] = { ping: async () => {} };

async function appWithProbe(sink: LogSink) {
  const app = await buildApp({ db: okDb, logger: createLogger("info", sink) });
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
  const app = await buildApp({ db: okDb, logger: createLogger("info", sink) });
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
  const app = await buildApp({ db, logger: createLogger("info", sink) });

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
