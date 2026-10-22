import { type DestinationStream, type Logger, pino } from "pino";
import type { LogLevel } from "./config.ts";

/**
 * JSON logger of the worker. Lines carry ids, counts and SQLSTATE codes only: no payloads, answer
 * values, names or connection strings (RFC-3 «Наблюдаемость»).
 */
export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  return pino(
    { level, base: { service: "worker" }, timestamp: pino.stdTimeFunctions.isoTime },
    destination,
  );
}
