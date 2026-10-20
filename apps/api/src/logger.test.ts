import { expect, test } from "vitest";
import { LogSink } from "../test/log-sink.ts";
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
