// S0-A5: configuration from the environment.
import { describe, expect, test } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

const SECRET = "s3cr3t-value-never-printed";
const valid = {
  DATABASE_URL_APP: `postgres://sfa_app:${SECRET}@db:5432/sfa`,
  DATABASE_URL_PLATFORM: `postgres://sfa_platform:${SECRET}@db:5432/sfa`,
  JWT_SECRET: `${SECRET}-padded-to-32-chars`,
};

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
      databaseUrlPlatform: valid.DATABASE_URL_PLATFORM,
      jwtSecret: valid.JWT_SECRET,
      dbKeySecret: undefined,
      connectorSecretKey: undefined,
      adminOrigin: undefined,
      loginLimits: { perEmail: 5, perIp: 20, windowSeconds: 900 },
      refreshRetryWindowSeconds: 86_400,
      trustProxy: false,
      host: "0.0.0.0",
      port: 3000,
      logLevel: "info",
      sentry: undefined,
      photoStorage: undefined,
      minAppVersion: "0.0.0",
      assistant: {
        apiKey: undefined,
        model: "claude-opus-5-5",
        limits: { userDaily: 50, clientMonthly: 3000 },
      },
    });
  });

  test("the help assistant (ADR-0122): the key, the model and the limits", () => {
    expect(
      loadConfig({
        ...valid,
        ANTHROPIC_API_KEY: SECRET,
        ASSISTANT_MODEL: "claude-haiku-5-5",
        ASSISTANT_USER_DAILY_LIMIT: "20",
        ASSISTANT_CLIENT_MONTHLY_LIMIT: "",
      }).assistant,
    ).toEqual({
      apiKey: SECRET,
      model: "claude-haiku-5-5",
      limits: { userDaily: 20, clientMonthly: 3000 },
    });
    const problems = problemsOf({
      ...valid,
      ANTHROPIC_API_KEY: SECRET,
      ASSISTANT_USER_DAILY_LIMIT: "0",
    });
    expect(problems).toEqual([expect.stringMatching(/^ASSISTANT_USER_DAILY_LIMIT /)]);
    expect(problems.join()).not.toContain(SECRET);
  });

  test("MIN_APP_VERSION: a version with an optional build number (ADR-0044)", () => {
    expect(loadConfig({ ...valid, MIN_APP_VERSION: "1.4.0+12" }).minAppVersion).toBe("1.4.0+12");
    expect(loadConfig({ ...valid, MIN_APP_VERSION: "2.0.0" }).minAppVersion).toBe("2.0.0");
    expect(problemsOf({ ...valid, MIN_APP_VERSION: "1.4" })).toEqual([
      "MIN_APP_VERSION must be a version like 1.4.0 or 1.4.0+12",
    ]);
  });

  test("photo storage: all of bucket and keys, endpoint and path style optional", () => {
    const storage = {
      S3_BUCKET_PHOTOS: "sfa-photos",
      S3_ACCESS_KEY_ID: "key-id",
      S3_SECRET_ACCESS_KEY: SECRET,
    };
    expect(loadConfig({ ...valid, ...storage }).photoStorage).toEqual({
      endpoint: undefined,
      region: "us-east-1",
      bucket: "sfa-photos",
      forcePathStyle: false,
      accessKeyId: "key-id",
      secretAccessKey: SECRET,
    });
    expect(
      loadConfig({
        ...valid,
        ...storage,
        S3_ENDPOINT: "http://localhost:9000",
        S3_REGION: "eu-central-003",
        S3_FORCE_PATH_STYLE: "true",
      }).photoStorage,
    ).toMatchObject({
      endpoint: "http://localhost:9000",
      region: "eu-central-003",
      forcePathStyle: true,
    });
  });

  test("photo storage: a partial set names the missing variables, never the values", () => {
    expect(problemsOf({ ...valid, S3_SECRET_ACCESS_KEY: SECRET })).toEqual([
      "S3_BUCKET_PHOTOS is not set (photo storage needs S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)",
      "S3_ACCESS_KEY_ID is not set (photo storage needs S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)",
    ]);
    expect(problemsOf({ ...valid, S3_ENDPOINT: "not a url" })).toEqual([
      "S3_ENDPOINT must be an http(s) URL",
    ]);
  });

  test("explicit values", () => {
    const config = loadConfig({
      ...valid,
      HOST: "127.0.0.1",
      PORT: "8080",
      LOG_LEVEL: "debug",
      ADMIN_ORIGIN: "https://admin.staging.sfa.octomatica.io",
      LOGIN_LIMIT_PER_EMAIL: "3",
      LOGIN_LIMIT_PER_IP: "10",
      LOGIN_LIMIT_WINDOW_SECONDS: "60",
      TRUST_PROXY: "true",
      SENTRY_DSN: "https://public@o1.ingest.sentry.io/2",
      SENTRY_ENVIRONMENT: "staging",
      SENTRY_RELEASE: "0123abc",
    });
    expect(config).toMatchObject({
      host: "127.0.0.1",
      port: 8080,
      logLevel: "debug",
      adminOrigin: "https://admin.staging.sfa.octomatica.io",
      loginLimits: { perEmail: 3, perIp: 10, windowSeconds: 60 },
      trustProxy: true,
      sentry: {
        dsn: "https://public@o1.ingest.sentry.io/2",
        environment: "staging",
        release: "0123abc",
      },
    });
  });

  test("Sentry: DSN alone turns it on with the local environment; empty DSN keeps it off", () => {
    expect(
      loadConfig({ ...valid, SENTRY_DSN: "https://public@o1.ingest.sentry.io/2" }).sentry,
    ).toEqual({
      dsn: "https://public@o1.ingest.sentry.io/2",
      environment: "local",
      release: undefined,
    });
    expect(loadConfig({ ...valid, SENTRY_DSN: "", SENTRY_ENVIRONMENT: "staging" }).sentry).toBe(
      undefined,
    );
  });

  test("refresh retry window (ADR-0014): seconds, 0 turns it off, negative or fractional is rejected", () => {
    expect(
      loadConfig({ ...valid, REFRESH_RETRY_WINDOW_SECONDS: "60" }).refreshRetryWindowSeconds,
    ).toBe(60);
    expect(
      loadConfig({ ...valid, REFRESH_RETRY_WINDOW_SECONDS: "0" }).refreshRetryWindowSeconds,
    ).toBe(0);
    expect(
      loadConfig({ ...valid, REFRESH_RETRY_WINDOW_SECONDS: "" }).refreshRetryWindowSeconds,
    ).toBe(86_400);
    for (const bad of ["-1", "1.5", "day"]) {
      expect(problemsOf({ ...valid, REFRESH_RETRY_WINDOW_SECONDS: bad })).toEqual([
        expect.stringMatching(/^REFRESH_RETRY_WINDOW_SECONDS /),
      ]);
    }
  });

  test("DB_KEY_SECRET (ADR-0042): 32 bytes in base64, anything else rejected without its value", () => {
    const secret = Buffer.alloc(32, 7);
    expect(loadConfig({ ...valid, DB_KEY_SECRET: secret.toString("base64") }).dbKeySecret).toEqual(
      secret,
    );
    expect(loadConfig({ ...valid, DB_KEY_SECRET: "" }).dbKeySecret).toBeUndefined();
    for (const bad of [Buffer.alloc(16, 7).toString("base64"), `${SECRET}${SECRET}xx`]) {
      expect(problemsOf({ ...valid, DB_KEY_SECRET: bad })).toEqual([
        "DB_KEY_SECRET must be 32 bytes in base64 (openssl rand -base64 32)",
      ]);
    }
  });

  test("CONNECTOR_SECRET_KEY (ADR-0134): 32 bytes in base64, anything else rejected without its value", () => {
    const key = Buffer.alloc(32, 9);
    expect(
      loadConfig({ ...valid, CONNECTOR_SECRET_KEY: key.toString("base64") }).connectorSecretKey,
    ).toEqual(key);
    expect(loadConfig({ ...valid, CONNECTOR_SECRET_KEY: "" }).connectorSecretKey).toBeUndefined();
    expect(problemsOf({ ...valid, CONNECTOR_SECRET_KEY: SECRET })).toEqual([
      "CONNECTOR_SECRET_KEY must be 32 bytes in base64 (openssl rand -base64 32)",
    ]);
  });

  test("a DSN that is not a URL is rejected without its value", () => {
    expect(problemsOf({ ...valid, SENTRY_DSN: SECRET })).toEqual([
      "SENTRY_DSN must be a Sentry DSN URL",
    ]);
  });

  test("missing required variables are named", () => {
    expect(problemsOf({})).toEqual([
      "DATABASE_URL_APP is not set",
      "DATABASE_URL_PLATFORM is not set",
      "JWT_SECRET is not set",
    ]);
  });

  test("empty value counts as not set", () => {
    expect(problemsOf({ ...valid, DATABASE_URL_APP: "" })).toEqual(["DATABASE_URL_APP is not set"]);
  });

  test("a short JWT secret and an admin origin with a path are rejected without values", () => {
    expect(
      problemsOf({ ...valid, JWT_SECRET: "s3cr3t", ADMIN_ORIGIN: "https://admin.example/app" }),
    ).toEqual([
      "JWT_SECRET must be at least 32 characters",
      "ADMIN_ORIGIN must be an origin like https://admin.example.com",
    ]);
  });

  test("invalid secret is reported without its value", () => {
    const problems = problemsOf({ ...valid, DATABASE_URL_APP: `mysql://root:${SECRET}@db/sfa` });
    expect(problems).toEqual(["DATABASE_URL_APP must be a postgres:// URL"]);
    expect(problemsOf({ ...valid, DATABASE_URL_APP: SECRET })).toEqual([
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
