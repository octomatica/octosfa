// The stored query of an export (ADR-0074 п. 2): the API compiled it and wrote its SQL text with
// `$n` placeholders and the parameter values; the worker runs it unchanged, as sfa_app with the
// context of the export's project, through a cursor so that rows come in batches.
import { type AppDatabase, type SQL, sql, type Transaction } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";

export interface StoredQuery {
  text: string;
  params: unknown[];
}

/**
 * The stored text as an SQL object of drizzle: text between placeholders as is, each `$n` — the
 * n-th value as a parameter again. Placeholders inside quoted literals and identifiers are text.
 */
export function storedSql(query: StoredQuery): SQL {
  const chunks: SQL[] = [];
  let text = "";
  let quote: string | undefined;
  for (let i = 0; i < query.text.length; i++) {
    const c = query.text[i] as string;
    if (quote !== undefined) {
      text += c;
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      text += c;
      continue;
    }
    const placeholder = c === "$" ? /^\$(\d+)/.exec(query.text.slice(i)) : null;
    if (placeholder === null) {
      text += c;
      continue;
    }
    const n = Number(placeholder[1]);
    if (n < 1 || n > query.params.length) {
      throw new Error(`stored query: placeholder $${n} has no value`);
    }
    chunks.push(sql.raw(text), sql`${query.params[n - 1]}`);
    text = "";
    i += placeholder[0].length - 1;
  }
  chunks.push(sql.raw(text));
  return sql.join(chunks);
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
      await tx.execute(sql`DECLARE export_rows NO SCROLL CURSOR FOR ${storedSql(query)}`);
      const fetch = sql.raw(`FETCH FORWARD ${Math.trunc(options.batch)} FROM export_rows`);
      return consume(async () => (await tx.execute<Record<string, unknown>>(fetch)).rows);
    },
    { accessMode: "read only" },
  );
}
