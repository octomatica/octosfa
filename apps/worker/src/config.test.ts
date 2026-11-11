import { generateKeyPairSync, randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { ConfigError, loadConfig } from "./config.ts";

test("defaults; Sentry only with a DSN", () => {
  expect(loadConfig({ DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa", HEALTH_PORT: "" })).toEqual({
    databaseUrlApp: "postgres://sfa_app:x@db/sfa",
    healthPort: 3001,
    pollSeconds: 5,
    logLevel: "info",
    jobs: undefined,
    storage: undefined,
    redisUrl: undefined,
    fcm: undefined,
    connectorKeys: undefined,
    connectorAllowPrivate: false,
    retentionMinutes: 60,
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

test("thumbnails need Valkey and the whole photo storage", () => {
  const base = { DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa" };
  const storage = {
    S3_BUCKET_PHOTOS: "photos",
    S3_ACCESS_KEY_ID: "key",
    S3_SECRET_ACCESS_KEY: "secret",
  };
  expect(loadConfig({ ...base, ...storage }).jobs).toBeUndefined();
  expect(loadConfig({ ...base, REDIS_URL: "redis://valkey:6379" }).jobs).toBeUndefined();
  expect(
    loadConfig({
      ...base,
      ...storage,
      REDIS_URL: "redis://valkey:6379",
      S3_ENDPOINT: "http://minio:9000",
      S3_FORCE_PATH_STYLE: "true",
    }).jobs,
  ).toEqual({
    redisUrl: "redis://valkey:6379",
    storage: {
      endpoint: "http://minio:9000",
      region: "us-east-1",
      bucket: "photos",
      forcePathStyle: true,
      accessKeyId: "key",
      secretAccessKey: "secret",
    },
  });
  let error: unknown;
  try {
    loadConfig({
      ...base,
      REDIS_URL: "valkey secret",
      S3_ENDPOINT: "ftp://x",
      S3_FORCE_PATH_STYLE: "yes",
      S3_BUCKET_PHOTOS: "photos",
    });
  } catch (err) {
    error = err;
  }
  expect((error as ConfigError).problems).toEqual([
    "REDIS_URL must be a redis:// URL",
    "S3_ENDPOINT must be an http(s) URL",
    "S3_FORCE_PATH_STYLE must be true or false",
    "S3_ACCESS_KEY_ID is not set (photo storage needs S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)",
    "S3_SECRET_ACCESS_KEY is not set (photo storage needs S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY)",
  ]);
  expect((error as Error).message).not.toContain("secret");
});

test("push: the service account of FCM is parsed; a bad one is named, not printed", () => {
  const base = {
    DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa",
    REDIS_URL: "redis://valkey:6379",
  };
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const json = JSON.stringify({
    project_id: "octosfa-staging",
    client_email: "push@octosfa-staging.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  });
  const config = loadConfig({ ...base, FCM_SERVICE_ACCOUNT_JSON: json });
  expect(config.redisUrl).toBe("redis://valkey:6379");
  expect(config.fcm).toMatchObject({
    projectId: "octosfa-staging",
    clientEmail: "push@octosfa-staging.iam.gserviceaccount.com",
    tokenUri: "https://oauth2.googleapis.com/token",
  });
  let error: unknown;
  try {
    loadConfig({ ...base, FCM_SERVICE_ACCOUNT_JSON: '{"private_key": "secret"}' });
  } catch (err) {
    error = err;
  }
  expect((error as ConfigError).problems).toEqual([
    "FCM_SERVICE_ACCOUNT_JSON must be the JSON key of a service account (project_id, client_email, private_key)",
  ]);
  expect((error as Error).message).not.toContain("secret");
});

test("connector keys (ADR-0134 п. 2): 32 bytes in base64, the previous one only with a current one", () => {
  const db = { DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa" };
  const current = randomBytes(32);
  const previous = randomBytes(32);
  const keys = loadConfig({
    ...db,
    CONNECTOR_SECRET_KEY: current.toString("base64"),
    CONNECTOR_SECRET_KEY_PREVIOUS: previous.toString("base64"),
    CONNECTOR_ALLOW_PRIVATE_ADDRESSES: "true",
  });
  expect(keys.connectorKeys?.current.equals(current)).toBe(true);
  expect(keys.connectorKeys?.previous?.equals(previous)).toBe(true);
  expect(keys.connectorAllowPrivate).toBe(true);
  const short = randomBytes(16).toString("base64");
  let error: unknown;
  try {
    loadConfig({
      ...db,
      CONNECTOR_SECRET_KEY: short,
      CONNECTOR_ALLOW_PRIVATE_ADDRESSES: "yes",
    });
  } catch (err) {
    error = err;
  }
  expect((error as ConfigError).problems).toEqual([
    "CONNECTOR_SECRET_KEY must be 32 bytes in base64 (openssl rand -base64 32)",
    "CONNECTOR_ALLOW_PRIVATE_ADDRESSES must be true or false",
  ]);
  expect((error as Error).message).not.toContain(short);
  expect(() =>
    loadConfig({ ...db, CONNECTOR_SECRET_KEY_PREVIOUS: previous.toString("base64") }),
  ).toThrow("CONNECTOR_SECRET_KEY_PREVIOUS is set without CONNECTOR_SECRET_KEY");
});
