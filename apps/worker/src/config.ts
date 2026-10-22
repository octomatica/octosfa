// Environment of the worker. Like the API it names a bad variable, never its value.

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
  /** Unset: error reporting is off (local, tests). */
  sentry: { dsn: string; environment: string; release: string | undefined } | undefined;
}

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
  const logLevel = (get("LOG_LEVEL") ?? "info") as LogLevel;
  if (!LOG_LEVELS.includes(logLevel))
    problems.push(`LOG_LEVEL must be one of ${LOG_LEVELS.join(", ")}`);
  const dsn = get("SENTRY_DSN");
  if (dsn !== undefined && !isUrl(dsn, ["http:", "https:"])) {
    problems.push("SENTRY_DSN must be a Sentry DSN URL");
  }
  if (problems.length > 0) throw new ConfigError(problems);
  return {
    databaseUrlApp: databaseUrlApp as string,
    healthPort,
    pollSeconds,
    logLevel,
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
