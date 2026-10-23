import { expect, test } from "vitest";
import { LogSink } from "../test/log-sink.ts";
import { FILTERED } from "./errors.ts";
import { createLogger, REDACTED } from "./logger.ts";

test("secrets are redacted at the top level and nested up to three levels", () => {
  const sink = new LogSink();
  const log = createLogger("info", sink);
  log.info(
    {
      password: "p0",
      body: { password: "p1", refreshToken: "r1", refresh_token: "r2", login: "anna" },
      req: { headers: { authorization: "Bearer a1", cookie: "sid=c1", host: "api" } },
      res: { headers: { "set-cookie": "sid=c2" } },
      deep: { a: { b: { access_token: "t3" } } },
      storage: { secretAccessKey: "s1", secret_access_key: "s2", bucket: "photos" },
      dbKey: { key: "k1" },
    },
    "probe",
  );

  const [line] = sink.lines;
  expect(line).toMatchObject({
    password: REDACTED,
    body: { password: REDACTED, refreshToken: REDACTED, refresh_token: REDACTED, login: "anna" },
    req: { headers: { authorization: REDACTED, cookie: REDACTED, host: "api" } },
    res: { headers: { "set-cookie": REDACTED } },
    deep: { a: { b: { access_token: REDACTED } } },
    storage: { secretAccessKey: REDACTED, secret_access_key: REDACTED, bucket: "photos" },
    dbKey: { key: REDACTED },
  });
  for (const secret of ["p0", "p1", "r1", "r2", "a1", "c1", "c2", "t3", "s1", "s2", "k1"]) {
    expect(sink.text).not.toContain(secret);
  }
});

test("lines are JSON with level, ISO time and message", () => {
  const sink = new LogSink();
  createLogger("warn", sink).info("dropped");
  createLogger("warn", sink).warn("kept");
  expect(sink.lines).toHaveLength(1);
  expect(sink.lines[0]).toMatchObject({ level: 40, msg: "kept" });
  expect(String(sink.lines[0]?.time)).toMatch(/^\d{4}-\d{2}-\d{2}T/);
});

/** The shape of drizzle-orm's `DrizzleQueryError` (errors.js) with a pg `DatabaseError` cause. */
function failedQuery(): Error {
  const cause = Object.assign(
    new Error('duplicate key value violates unique constraint "users_email_key"'),
    {
      code: "23505",
      constraint: "users_email_key",
      detail: "Key (email)=(anna@example.test) already exists.",
    },
  );
  const params = ["anna@example.test", "Anna Field", "$argon2id$v=19$m=19456,t=2,p=1$abc$def"];
  return Object.assign(
    new Error(
      `Failed query: insert into "users" ("email", "name", "password_hash") values ($1, $2, $3)\nparams: ${params}`,
      { cause },
    ),
    { query: 'insert into "users" ("email", "name", "password_hash") values ($1, $2, $3)', params },
  );
}

const ROW_VALUES = ["anna@example.test", "Anna Field", "argon2id"];

test("an error keeps its SQL, code and cause but not the values of the row (#291)", () => {
  const sink = new LogSink();
  createLogger("info", sink).error({ err: failedQuery() }, "request failed");

  const [line] = sink.lines;
  const err = line?.err as Record<string, unknown>;
  expect(err.message).toBe(
    `Failed query: insert into "users" ("email", "name", "password_hash") values ($1, $2, $3)\nparams: ${FILTERED}: duplicate key value violates unique constraint "users_email_key"`,
  );
  expect(err.query).toContain("values ($1, $2, $3)");
  expect(err.stack).toContain(`params: ${FILTERED}`);
  expect(err.stack).toContain("caused by: Error: duplicate key value");
  expect(err).not.toHaveProperty("params");
  for (const value of ROW_VALUES) expect(sink.text).not.toContain(value);
});

test("a Postgres error logged directly loses its detail, keeps code and constraint", () => {
  const sink = new LogSink();
  const err = failedQuery().cause;
  createLogger("info", sink).warn({ err }, "probe");

  expect(sink.lines[0]?.err).toMatchObject({ code: "23505", constraint: "users_email_key" });
  expect(sink.lines[0]?.err).not.toHaveProperty("detail");
  expect(sink.text).not.toContain("anna@example.test");
});

test("emails and tokens in messages of nested aggregate errors are scrubbed", () => {
  const sink = new LogSink();
  const err = new AggregateError(
    [failedQuery(), new Error("no user anna@example.test"), "not an error"],
    "several failed",
  );
  createLogger("info", sink).error({ err }, "probe");

  for (const value of ROW_VALUES) expect(sink.text).not.toContain(value);
  expect(sink.text).toContain("several failed");
  expect(sink.text).toContain(`no user ${FILTERED}`);
});

test("values that are not errors pass through the err serializer as they are", () => {
  const sink = new LogSink();
  createLogger("info", sink).warn({ err: "plain text" }, "probe");
  expect(sink.lines[0]?.err).toBe("plain text");
});
