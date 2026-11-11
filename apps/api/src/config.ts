import { z } from "zod";
import { isAppVersion, NO_MINIMUM_APP_VERSION } from "./modules/sync/index.ts";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/** An unset variable and an empty one are the same: "not set". */
const unsetIfEmpty = (v: unknown) => (v === "" ? undefined : v);

function isPostgresUrl(value: string): boolean {
  try {
    return ["postgres:", "postgresql:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function isHttpUrl(value: string): boolean {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function isOrigin(value: string): boolean {
  try {
    const u = new URL(value);
    return ["http:", "https:"].includes(u.protocol) && u.origin === value;
  } catch {
    return false;
  }
}

const EnvSchema = z.object({
  /** `sfa_app` role (ADR-0001). Secret: never printed. */
  DATABASE_URL_APP: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isPostgresUrl, "must be a postgres:// URL"),
  ),
  /** `sfa_platform` role, used only by the `auth` module (ADR-0001). Secret. */
  DATABASE_URL_PLATFORM: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isPostgresUrl, "must be a postgres:// URL"),
  ),
  /** HS256 key of access tokens (ADR-0006: secret of the environment). */
  JWT_SECRET: z.preprocess(unsetIfEmpty, z.string().min(32, "must be at least 32 characters")),
  /**
   * Key that encrypts the copies of local database keys (ADR-0042 п. 2): 32 random bytes, base64.
   * Secret of the environment: never printed. Unset — the copy routes answer 503.
   */
  DB_KEY_SECRET: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .refine(
        (v) => /^[A-Za-z0-9+/]{43}=$/.test(v) && Buffer.from(v, "base64").length === 32,
        "must be 32 bytes in base64 (openssl rand -base64 32)",
      )
      .optional(),
  ),
  /**
   * Key that seals the webhook secrets of projects (ADR-0134 п. 2): 32 random bytes, base64; the
   * worker has the same key to open them. Secret of the environment: never printed. Unset — a
   * webhook secret cannot be issued (503), the rest of the connector settings works.
   */
  CONNECTOR_SECRET_KEY: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .refine(
        (v) => /^[A-Za-z0-9+/]{43}=$/.test(v) && Buffer.from(v, "base64").length === 32,
        "must be 32 bytes in base64 (openssl rand -base64 32)",
      )
      .optional(),
  ),
  /** Origin of the admin app (`https://admin.example`): the only origin allowed by CORS. */
  ADMIN_ORIGIN: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isOrigin, "must be an origin like https://admin.example.com").optional(),
  ),
  /** Failed sign-ins per email / per IP within the window before 429 (ADR-0002). */
  LOGIN_LIMIT_PER_EMAIL: z.preprocess(unsetIfEmpty, z.coerce.number().int().min(1).default(5)),
  LOGIN_LIMIT_PER_IP: z.preprocess(unsetIfEmpty, z.coerce.number().int().min(1).default(20)),
  LOGIN_LIMIT_WINDOW_SECONDS: z.preprocess(
    unsetIfEmpty,
    z.coerce.number().int().min(1).default(900),
  ),
  /**
   * ADR-0014: a used refresh token retried within this many seconds is forgiven when the reply to
   * its exchange was evidently lost. 0 turns forgiveness off (plain ADR-0002 reuse rule).
   */
  REFRESH_RETRY_WINDOW_SECONDS: z.preprocess(
    unsetIfEmpty,
    z.coerce.number().int().min(0).default(86_400),
  ),
  /** `true` behind a reverse proxy: the client IP is taken from X-Forwarded-For. */
  TRUST_PROXY: z.preprocess(unsetIfEmpty, z.enum(["true", "false"]).default("false")),
  HOST: z.preprocess(unsetIfEmpty, z.string().default("0.0.0.0")),
  PORT: z.preprocess(unsetIfEmpty, z.coerce.number().int().min(0).max(65535).default(3000)),
  LOG_LEVEL: z.preprocess(unsetIfEmpty, z.enum(LOG_LEVELS).default("info")),
  /** Sentry project of the API (task 0.11). Unset: error reporting is off (local, tests). */
  SENTRY_DSN: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isHttpUrl, "must be a Sentry DSN URL").optional(),
  ),
  /** `staging`, `production`; tells environments apart in Sentry. */
  SENTRY_ENVIRONMENT: z.preprocess(unsetIfEmpty, z.string().default("local")),
  /** Version of the running code (commit sha, set when the image is built). */
  SENTRY_RELEASE: z.preprocess(unsetIfEmpty, z.string().optional()),
  /**
   * Photo storage, S3-compatible (RFC-1 «Фото»): MinIO locally and in CI, B2 on staging (task
   * 1.13). Bucket and keys are set together or not at all; unset — the photo routes answer 503.
   */
  S3_ENDPOINT: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isHttpUrl, "must be an http(s) URL").optional(),
  ),
  S3_REGION: z.preprocess(unsetIfEmpty, z.string().default("us-east-1")),
  S3_BUCKET_PHOTOS: z.preprocess(unsetIfEmpty, z.string().optional()),
  /** `true` for MinIO: bucket in the path, not in the host name. */
  S3_FORCE_PATH_STYLE: z.preprocess(unsetIfEmpty, z.enum(["true", "false"]).default("false")),
  S3_ACCESS_KEY_ID: z.preprocess(unsetIfEmpty, z.string().optional()),
  /** Secret of the environment (ADR-0006): never printed. */
  S3_SECRET_ACCESS_KEY: z.preprocess(unsetIfEmpty, z.string().optional()),
  /**
   * Oldest app version the mobile API still serves pull and config to (ADR-0044): `X.Y.Z` or
   * `X.Y.Z+build`. Unset — no minimum (`0.0.0`).
   */
  MIN_APP_VERSION: z.preprocess(
    unsetIfEmpty,
    z
      .string()
      .refine(isAppVersion, "must be a version like 1.4.0 or 1.4.0+12")
      .default(NO_MINIMUM_APP_VERSION),
  ),
  /**
   * Key of the Claude API for the help assistant (ADR-0122). Secret of the environment: never
   * printed. Unset — the assistant is off (no button in the admin).
   */
  ANTHROPIC_API_KEY: z.preprocess(unsetIfEmpty, z.string().optional()),
  /** The model of the assistant; another one only after the check questions (ADR-0122 п. 9). */
  ASSISTANT_MODEL: z.preprocess(unsetIfEmpty, z.string().default("claude-opus-5-5")),
  /** Questions to the assistant per user per day, per client per month (ADR-0122 п. 8). */
  ASSISTANT_USER_DAILY_LIMIT: z.preprocess(
    unsetIfEmpty,
    z.coerce.number().int().min(1).default(50),
  ),
  ASSISTANT_CLIENT_MONTHLY_LIMIT: z.preprocess(
    unsetIfEmpty,
    z.coerce.number().int().min(1).default(3000),
  ),
});

/** Variables that configure the photo storage together: all of them or none. */
const STORAGE_VARIABLES = ["S3_BUCKET_PHOTOS", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  databaseUrlApp: string;
  databaseUrlPlatform: string;
  jwtSecret: string;
  /** 32 bytes; undefined — key copies are off (routes answer 503). Secret: never printed. */
  dbKeySecret: Buffer | undefined;
  /** `CONNECTOR_SECRET_KEY`, 32 bytes; undefined — webhook secrets cannot be issued. */
  connectorSecretKey: Buffer | undefined;
  adminOrigin: string | undefined;
  loginLimits: { perEmail: number; perIp: number; windowSeconds: number };
  /** Seconds; 0 — retries of a used refresh token are never forgiven. */
  refreshRetryWindowSeconds: number;
  trustProxy: boolean;
  host: string;
  port: number;
  logLevel: LogLevel;
  /** Error reporting; undefined — off. */
  sentry: { dsn: string; environment: string; release: string | undefined } | undefined;
  /** Photo storage; undefined — not configured, the photo routes answer 503. */
  photoStorage: PhotoStorageConfig | undefined;
  /** Oldest app version served pull and config (ADR-0044); `0.0.0` — no minimum. */
  minAppVersion: string;
  assistant: AssistantConfig;
}

export interface AssistantConfig {
  /** Unset — the assistant is off. Secret: never printed. */
  apiKey: string | undefined;
  model: string;
  limits: { userDaily: number; clientMonthly: number };
}

export interface PhotoStorageConfig {
  /** Unset: the AWS endpoint of the region. */
  endpoint: string | undefined;
  region: string;
  bucket: string;
  forcePathStyle: boolean;
  accessKeyId: string;
  /** Secret: never printed. */
  secretAccessKey: string;
}

/** Invalid environment. `problems` name the variables and never contain their values. */
export class ConfigError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super(`invalid configuration: ${problems.join("; ")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    // Zod messages describe the expected shape only; the input value is never included.
    const problems = parsed.error.issues.map((issue) => {
      const name = String(issue.path[0]);
      return unsetIfEmpty(env[name]) === undefined
        ? `${name} is not set`
        : `${name} ${issue.message}`;
    });
    throw new ConfigError(problems);
  }
  const e = parsed.data;
  const storageSet = STORAGE_VARIABLES.filter((name) => e[name] !== undefined);
  if (storageSet.length > 0 && storageSet.length < STORAGE_VARIABLES.length) {
    throw new ConfigError(
      STORAGE_VARIABLES.filter((name) => e[name] === undefined).map(
        (name) => `${name} is not set (photo storage needs ${STORAGE_VARIABLES.join(", ")})`,
      ),
    );
  }
  return {
    databaseUrlApp: e.DATABASE_URL_APP,
    databaseUrlPlatform: e.DATABASE_URL_PLATFORM,
    jwtSecret: e.JWT_SECRET,
    dbKeySecret: e.DB_KEY_SECRET ? Buffer.from(e.DB_KEY_SECRET, "base64") : undefined,
    connectorSecretKey: e.CONNECTOR_SECRET_KEY
      ? Buffer.from(e.CONNECTOR_SECRET_KEY, "base64")
      : undefined,
    adminOrigin: e.ADMIN_ORIGIN,
    loginLimits: {
      perEmail: e.LOGIN_LIMIT_PER_EMAIL,
      perIp: e.LOGIN_LIMIT_PER_IP,
      windowSeconds: e.LOGIN_LIMIT_WINDOW_SECONDS,
    },
    refreshRetryWindowSeconds: e.REFRESH_RETRY_WINDOW_SECONDS,
    trustProxy: e.TRUST_PROXY === "true",
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    sentry: e.SENTRY_DSN
      ? { dsn: e.SENTRY_DSN, environment: e.SENTRY_ENVIRONMENT, release: e.SENTRY_RELEASE }
      : undefined,
    photoStorage:
      e.S3_BUCKET_PHOTOS && e.S3_ACCESS_KEY_ID && e.S3_SECRET_ACCESS_KEY
        ? {
            endpoint: e.S3_ENDPOINT,
            region: e.S3_REGION,
            bucket: e.S3_BUCKET_PHOTOS,
            forcePathStyle: e.S3_FORCE_PATH_STYLE === "true",
            accessKeyId: e.S3_ACCESS_KEY_ID,
            secretAccessKey: e.S3_SECRET_ACCESS_KEY,
          }
        : undefined,
    minAppVersion: e.MIN_APP_VERSION,
    assistant: {
      apiKey: e.ANTHROPIC_API_KEY,
      model: e.ASSISTANT_MODEL,
      limits: {
        userDaily: e.ASSISTANT_USER_DAILY_LIMIT,
        clientMonthly: e.ASSISTANT_CLIENT_MONTHLY_LIMIT,
      },
    },
  };
}
