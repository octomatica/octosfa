import { z } from "zod";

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

const EnvSchema = z.object({
  /** `sfa_app` role (ADR-0001). Secret: never printed. */
  DATABASE_URL_APP: z.preprocess(
    unsetIfEmpty,
    z.string().refine(isPostgresUrl, "must be a postgres:// URL"),
  ),
  HOST: z.preprocess(unsetIfEmpty, z.string().default("0.0.0.0")),
  PORT: z.preprocess(unsetIfEmpty, z.coerce.number().int().min(0).max(65535).default(3000)),
  LOG_LEVEL: z.preprocess(unsetIfEmpty, z.enum(LOG_LEVELS).default("info")),
});

export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppConfig {
  databaseUrlApp: string;
  host: string;
  port: number;
  logLevel: LogLevel;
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
  return { databaseUrlApp: e.DATABASE_URL_APP, host: e.HOST, port: e.PORT, logLevel: e.LOG_LEVEL };
}
