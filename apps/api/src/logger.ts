import { type DestinationStream, type Logger, pino } from "pino";
import type { LogLevel } from "./config.ts";

/** Keys whose values never reach the log (RFC-3 «Наблюдаемость»), at any of the first 3 levels. */
const SECRET_KEYS = [
  "authorization",
  "cookie",
  "set-cookie",
  "password",
  "currentPassword",
  "current_password",
  "newPassword",
  "new_password",
  "token",
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "secretAccessKey",
  "secret_access_key",
  // ADR-0042: the raw key of a phone database (body of `PUT /db-keys/{db_id}`).
  "key",
];

/** Redaction paths (fast-redact syntax): `key`, `*.key`, `*.*.key`, `*.*.*.key`. */
export const REDACT_PATHS = SECRET_KEYS.flatMap((key) => {
  const k = /^[A-Za-z_]\w*$/.test(key) ? key : `["${key}"]`;
  const dot = k.startsWith("[") ? "" : ".";
  return [k, `*${dot}${k}`, `*.*${dot}${k}`, `*.*.*${dot}${k}`];
});

export const REDACTED = "[Redacted]";

/**
 * JSON logger of the API. Fastify logs requests with `request_id`; request bodies and headers are
 * not logged by default, and redaction covers them when some code logs them anyway.
 */
export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      redact: { paths: REDACT_PATHS, censor: REDACTED },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
