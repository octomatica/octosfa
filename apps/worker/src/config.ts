// Environment of the worker. Like the API it names a bad variable, never its value.
import { ConnectorKeyError, type ConnectorSecretKeys, parseConnectorKey } from "@sfa/db";
import { type FcmServiceAccount, parseServiceAccount } from "./push/fcm.ts";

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
  /** Valkey of every BullMQ queue; thumbnails and exports also need the photo storage (`jobs`). */
  redisUrl: string | undefined;
  /**
   * Service account of Firebase Cloud Messaging (ADR-0116 п. 5), `FCM_SERVICE_ACCOUNT_JSON`. Unset,
   * or no Valkey: push is off, events in push_outbox are deleted unsent. Secret: never printed.
   */
  fcm: FcmServiceAccount | undefined;
  /**
   * Keys of the sealed webhook secrets (ADR-0134 п. 2), `CONNECTOR_SECRET_KEY` and, while the key
   * is being changed, `CONNECTOR_SECRET_KEY_PREVIOUS`. Unset, or no Valkey: orders are not sent,
   * they wait as `pending`. Secret: never printed.
   */
  connectorKeys: ConnectorSecretKeys | undefined;
  /**
   * `CONNECTOR_ALLOW_PRIVATE_ADDRESSES=true`: the webhook may call loopback and private addresses
   * (local work and tests only; ADR-0134 п. 6). Default false.
   */
  connectorAllowPrivate: boolean;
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
  const fcmJson = get("FCM_SERVICE_ACCOUNT_JSON");
  const fcm = fcmJson === undefined ? undefined : parseServiceAccount(fcmJson);
  if (typeof fcm === "string") problems.push(fcm);
  const key = (name: string) => {
    try {
      return parseConnectorKey(get(name), name);
    } catch (err) {
      if (!(err instanceof ConnectorKeyError)) throw err;
      problems.push(err.message);
      return undefined;
    }
  };
  const connectorKey = key("CONNECTOR_SECRET_KEY");
  const connectorPrevious = key("CONNECTOR_SECRET_KEY_PREVIOUS");
  if (connectorPrevious && !connectorKey && get("CONNECTOR_SECRET_KEY") === undefined) {
    problems.push("CONNECTOR_SECRET_KEY_PREVIOUS is set without CONNECTOR_SECRET_KEY");
  }
  const allowPrivate = get("CONNECTOR_ALLOW_PRIVATE_ADDRESSES") ?? "false";
  if (allowPrivate !== "true" && allowPrivate !== "false") {
    problems.push("CONNECTOR_ALLOW_PRIVATE_ADDRESSES must be true or false");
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
    redisUrl,
    fcm: fcm as FcmServiceAccount | undefined,
    connectorKeys: connectorKey
      ? { current: connectorKey, previous: connectorPrevious }
      : undefined,
    connectorAllowPrivate: allowPrivate === "true",
    retentionMinutes,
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
