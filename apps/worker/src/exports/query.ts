// The stored query of an export (ADR-0074 п. 2): the API compiled it and wrote its SQL text with
// `$n` placeholders and the parameter values; the worker runs it unchanged, as sfa_app with the
// context of the export's project, through a cursor so that rows come in batches.
import { type AppDatabase, sql, type Transaction } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";

export interface StoredQuery {
  text: string;
  params: unknown[];
}

/** Postgres `query_canceled` (57014): `statement_timeout`; drizzle wraps driver errors. */
export function isTimeout(err: unknown): boolean {
  for (let e = err; e instanceof Error; e = e.cause) {
    if ((e as Error & { code?: unknown }).code === "57014") return true;
  }
  return false;
}

export interface CursorOptions {
  /** Rows per FETCH. */
  batch: number;
  /** `statement_timeout` of each statement (RFC-5: an export runs up to 10 minutes). */
  timeoutMs: number;
}

/**
 * Runs `query` in a read-only transaction with the project context and hands `consume` a function
 * returning the next batch of rows (empty — no more).
 */
export function withCursor<T>(
  db: AppDatabase,
  project: ProjectContext,
  query: StoredQuery,
  options: CursorOptions,
  consume: (next: () => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return db.withContext(
    project,
    async (tx: Transaction) => {
      await tx.execute(
        sql`SELECT set_config('statement_timeout', ${String(options.timeoutMs)}, true)`,
      );
      // The text and its values go to the driver as they are: Postgres binds `$n` of DECLARE
      // through the extended protocol, and DECLARE takes one SELECT without data-modifying CTEs.
      await tx._.session
        .prepareQuery(
          { sql: `DECLARE export_rows NO SCROLL CURSOR FOR ${query.text}`, params: query.params },
          undefined,
          undefined,
          false,
        )
        .execute();
      const fetch = sql.raw(`FETCH FORWARD ${Math.trunc(options.batch)} FROM export_rows`);
      return consume(async () => (await tx.execute<Record<string, unknown>>(fetch)).rows);
    },
    { accessMode: "read only" },
  );
}
