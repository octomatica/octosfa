import { expect, test } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

test("defaults; Sentry only with a DSN", () => {
  expect(loadConfig({ DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa", HEALTH_PORT: "" })).toEqual({
    databaseUrlApp: "postgres://sfa_app:x@db/sfa",
    healthPort: 3001,
    pollSeconds: 5,
    logLevel: "info",
    sentry: undefined,
  });
  expect(
    loadConfig({
      DATABASE_URL_APP: "postgresql://sfa_app:x@db/sfa",
      SENTRY_DSN: "https://k@sentry.example/1",
      SENTRY_ENVIRONMENT: "staging",
      SENTRY_RELEASE: "abc",
    }).sentry,
  ).toEqual({ dsn: "https://k@sentry.example/1", environment: "staging", release: "abc" });
});

test("problems are named, values are not", () => {
  let error: unknown;
  try {
    loadConfig({ HEALTH_PORT: "70000", SENTRY_DSN: "not a url secret" });
  } catch (err) {
    error = err;
  }
  expect(error).toBeInstanceOf(ConfigError);
  expect((error as ConfigError).problems).toEqual([
    "DATABASE_URL_APP is not set",
    "HEALTH_PORT must be an integer from 0 to 65535",
    "SENTRY_DSN must be a Sentry DSN URL",
  ]);
  expect((error as Error).message).not.toContain("secret");
});
