import { type DestinationStream, type Logger, pino } from "pino";
import type { LogLevel } from "./config.ts";
import { scrubText } from "./errors.ts";

/**
 * Properties of a database error that hold values of the row: `params` of `DrizzleQueryError` and
 * `detail` of a Postgres error ("Key (email)=(…) already exists", "Failing row contains (…)").
 */
const ROW_VALUE_KEYS = ["params", "detail"];
const MAX_CAUSES = 8;

type SerializedError = ReturnType<typeof pino.stdSerializers.err>;

/**
 * The pino serializer of `err` (#291): the standard one, but every message in the chain of causes
 * is scrubbed like in Sentry (`params:` of a failed Drizzle query, emails, tokens), in `message` and
 * in `stack`, and properties with row values are dropped. SQL text, SQLSTATE codes and names of
 * constraints stay: they are what a failed query is debugged with.
 */
export function serializeError(err: unknown): unknown {
  if (!(err instanceof Error)) return pino.stdSerializers.err(err as Error);
  return scrubSerialized(pino.stdSerializers.err(err), err);
}

function scrubSerialized(out: SerializedError, raw: Error): SerializedError {
  const seen = new Set<unknown>();
  for (
    let e: unknown = raw;
    e instanceof Error && !seen.has(e) && seen.size < MAX_CAUSES;
    e = e.cause
  ) {
    seen.add(e);
    const clean = scrubText(e.message);
    if (clean === e.message || e.message === "") continue;
    out.message = out.message.split(e.message).join(clean);
    out.stack = out.stack.split(e.message).join(clean);
  }
  const fields = out as unknown as Record<string, unknown>;
  for (const key of ROW_VALUE_KEYS) delete fields[key];
  if (Array.isArray(out.aggregateErrors) && raw instanceof AggregateError) {
    out.aggregateErrors = out.aggregateErrors.map((item, i) =>
      raw.errors[i] instanceof Error ? scrubSerialized(item, raw.errors[i]) : item,
    );
  }
  return out;
}

/**
 * JSON logger of the worker. Lines carry ids, counts and SQLSTATE codes only: no payloads, answer
 * values, names or connection strings (RFC-3 «Наблюдаемость»).
 */
export function createLogger(level: LogLevel, destination?: DestinationStream): Logger {
  return pino(
    {
      level,
      base: { service: "worker" },
      serializers: { err: serializeError },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    destination,
  );
}
