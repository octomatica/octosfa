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
    retentionMinutes: 60,
    recognition: { provider: "off", intervalSeconds: 60, ratePerMinute: 30 },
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

test("shelf recognition: the provider by name, the interval and the rate in range", () => {
  const base = { DATABASE_URL_APP: "postgres://sfa_app:x@db/sfa" };
  expect(
    loadConfig({
      ...base,
      RECOGNITION_PROVIDER: "fake",
      RECOGNITION_INTERVAL_SECONDS: "30",
      RECOGNITION_RATE_PER_MINUTE: "5",
    }).recognition,
  ).toEqual({ provider: "fake", intervalSeconds: 30, ratePerMinute: 5 });
  let error: unknown;
  try {
    loadConfig({
      ...base,
      RECOGNITION_PROVIDER: "openai",
      RECOGNITION_INTERVAL_SECONDS: "1",
      RECOGNITION_RATE_PER_MINUTE: "0",
    });
  } catch (err) {
    error = err;
  }
  expect((error as ConfigError).problems).toEqual([
    "RECOGNITION_PROVIDER must be one of off, fake",
    "RECOGNITION_INTERVAL_SECONDS must be an integer from 10 to 3600",
    "RECOGNITION_RATE_PER_MINUTE must be an integer from 1 to 6000",
  ]);
});
