// Environment of the worker. Like the API it names a bad variable, never its value.
import { RECOGNITION_PROVIDERS, type RecognitionProviderName } from "./recognition/providers.ts";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface WorkerConfig {
  /** `sfa_app` (Г3, ADR-0064): the same role and RLS as the API. Secret: never printed. */
  databaseUrlApp: string;
  /** Port of `GET /health` on 127.0.0.1 inside the container (the Docker health-check). */
  healthPort: number;
  /** Seconds between polls of `rpt_outbox` when no NOTIFY came (Г2: 5 s). */
  pollSeconds: number;
  logLevel: LogLevel;
  /**
   * BullMQ jobs: thumbnails of photos (ADR-0067) and exports (ADR-0076) — the queues in Valkey and
   * the photo storage of the API. Unset (no `REDIS_URL` or no storage): the worker keeps the marts
   * only.
   */
  jobs: { redisUrl: string; storage: PhotoStorageConfig } | undefined;
  /**
   * Photo storage alone: retention deletes files without Valkey (ADR-0086). Unset: photos are not
   * deleted, service rows are.
   */
  storage: PhotoStorageConfig | undefined;
  /**
   * Shelf recognition (ADR-0113 п. 8): the provider, how often projects are planned and calls to
   * the provider per minute. Needs `jobs`; provider `off` — recognition does not run.
   */
  recognition: {
    provider: RecognitionProviderName;
    intervalSeconds: number;
    ratePerMinute: number;
  };
  /** Minutes between runs of retention (ADR-0086: hourly, so a file goes within an hour of its term). */
  retentionMinutes: number;
  /** Unset: error reporting is off (local, tests). */
  sentry: { dsn: string; environment: string; release: string | undefined } | undefined;
}

/** S3-compatible photo storage, the variables of the API (RFC-1 «Фото»): MinIO locally, B2 on staging. */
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

/** Variables that configure the photo storage together: all of them or none (as in the API). */
const STORAGE_VARIABLES = ["S3_BUCKET_PHOTOS", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`invalid configuration: ${problems.join("; ")}`);
    this.problems = problems;
  }
}

const isUrl = (value: string, protocols: string[]) => {
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export function loadConfig(env: Record<string, string | undefined>): WorkerConfig {
  const get = (name: string) => (env[name] === "" ? undefined : env[name]);
  const problems: string[] = [];
  const int = (name: string, fallback: number, min: number, max: number) => {
    const raw = get(name);
    if (raw === undefined) return fallback;
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      problems.push(`${name} must be an integer from ${min} to ${max}`);
    }
    return value;
  };

  const databaseUrlApp = get("DATABASE_URL_APP");
  if (databaseUrlApp === undefined) problems.push("DATABASE_URL_APP is not set");
  else if (!isUrl(databaseUrlApp, ["postgres:", "postgresql:"])) {
    problems.push("DATABASE_URL_APP must be a postgres:// URL");
  }
  const healthPort = int("HEALTH_PORT", 3001, 0, 65535);
  const pollSeconds = int("POLL_SECONDS", 5, 1, 3600);
  const retentionMinutes = int("RETENTION_INTERVAL_MINUTES", 60, 1, 1440);
  const provider = (get("RECOGNITION_PROVIDER") ?? "off") as RecognitionProviderName;
  if (!RECOGNITION_PROVIDERS.includes(provider)) {
    problems.push(`RECOGNITION_PROVIDER must be one of ${RECOGNITION_PROVIDERS.join(", ")}`);
  }
  const recognitionInterval = int("RECOGNITION_INTERVAL_SECONDS", 60, 10, 3600);
  const recognitionRate = int("RECOGNITION_RATE_PER_MINUTE", 30, 1, 6000);
  const logLevel = (get("LOG_LEVEL") ?? "info") as LogLevel;
  if (!LOG_LEVELS.includes(logLevel))
    problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
  const dsn = get("SENTRY_DSN");
  if (dsn !== undefined && !isUrl(dsn, ["http:", "https:"])) {
    problems.push("SENTRY_DSN must be a Sentry DSN URL");
  }
  const redisUrl = get("REDIS_URL");
  if (redisUrl !== undefined && !isUrl(redisUrl, ["redis:", "rediss:"])) {
    problems.push("REDIS_URL must be a redis:// URL");
  }
  const endpoint = get("S3_ENDPOINT");
  if (endpoint !== undefined && !isUrl(endpoint, ["http:", "https:"])) {
    problems.push("S3_ENDPOINT must be an http(s) URL");
  }
  const forcePathStyle = get("S3_FORCE_PATH_STYLE") ?? "false";
  if (forcePathStyle !== "true" && forcePathStyle !== "false") {
    problems.push("S3_FORCE_PATH_STYLE must be true or false");
  }
  const storageSet = STORAGE_VARIABLES.filter((name) => get(name) !== undefined);
  if (storageSet.length > 0 && storageSet.length < STORAGE_VARIABLES.length) {
    for (const name of STORAGE_VARIABLES.filter((n) => get(n) === undefined)) {
      problems.push(`${name} is not set (photo storage needs ${STORAGE_VARIABLES.join(", ")})`);
    }
  }
  if (problems.length > 0) throw new ConfigError(problems);
  const storage: PhotoStorageConfig | undefined =
    storageSet.length === STORAGE_VARIABLES.length
      ? {
          endpoint,
          region: get("S3_REGION") ?? "us-east-1",
          bucket: get("S3_BUCKET_PHOTOS") as string,
          forcePathStyle: forcePathStyle === "true",
          accessKeyId: get("S3_ACCESS_KEY_ID") as string,
          secretAccessKey: get("S3_SECRET_ACCESS_KEY") as string,
        }
      : undefined;
  return {
    databaseUrlApp: databaseUrlApp as string,
    healthPort,
    pollSeconds,
    logLevel,
    jobs: redisUrl && storage ? { redisUrl, storage } : undefined,
    storage,
    retentionMinutes,
    recognition: {
      provider,
      intervalSeconds: recognitionInterval,
      ratePerMinute: recognitionRate,
    },
    sentry:
      dsn === undefined
        ? undefined
        : {
            dsn,
            environment: get("SENTRY_ENVIRONMENT") ?? "local",
            release: get("SENTRY_RELEASE"),
          },
  };
}
