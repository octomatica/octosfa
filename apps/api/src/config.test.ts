// S0-A5: configuration from the environment.
import { describe, expect, test } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const SECRET = "s3cr3t-value-never-printed";
const valid = { DATABASE_URL_APP: `postgres://sfa_app:${SECRET}@db:5432/sfa` };

function problemsOf(env: Record<string, string | undefined>): string[] {
  try {
    loadConfig(env);
  } catch (err) {
    expect(err).toBeInstanceOf(ConfigError);
    expect((err as Error).message).not.toContain(SECRET);
    return (err as ConfigError).problems;
  }
  throw new Error("expected loadConfig to fail");
}

describe("loadConfig", () => {
  test("defaults for optional variables", () => {
    expect(loadConfig(valid)).toEqual({
      databaseUrlApp: valid.DATABASE_URL_APP,
      host: "0.0.0.0",
      port: 3000,
      logLevel: "info",
    });
  });

  test("explicit values", () => {
    const config = loadConfig({ ...valid, HOST: "127.0.0.1", PORT: "8080", LOG_LEVEL: "debug" });
    expect(config).toMatchObject({ host: "127.0.0.1", port: 8080, logLevel: "debug" });
  });

  test("missing database URL names the variable", () => {
    expect(problemsOf({})).toEqual(["DATABASE_URL_APP is not set"]);
  });

  test("empty value counts as not set", () => {
    expect(problemsOf({ DATABASE_URL_APP: "" })).toEqual(["DATABASE_URL_APP is not set"]);
  });

  test("invalid secret is reported without its value", () => {
    const problems = problemsOf({ DATABASE_URL_APP: `mysql://root:${SECRET}@db/sfa` });
    expect(problems).toEqual(["DATABASE_URL_APP must be a postgres:// URL"]);
    expect(problemsOf({ DATABASE_URL_APP: SECRET })).toEqual([
      "DATABASE_URL_APP must be a postgres:// URL",
    ]);
  });

  test("every invalid variable is listed", () => {
    const problems = problemsOf({ ...valid, PORT: "http", LOG_LEVEL: SECRET });
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^PORT /);
    expect(problems[1]).toMatch(/^LOG_LEVEL /);
  });
});
