import { sql } from "drizzle-orm";
import type { QueryConfig } from "pg";
import { contextSettings, type SessionContext } from "./context.ts";
import { type ConnectionConfig, openPool, type PoolOptions, type Transaction } from "./pool.ts";

/**
 * Pool of the `sfa_app` role. Every query runs inside `withContext`: there is no way to query
 * without a transaction context, and a query without tenant context sees no client rows.
 */
export interface AppDatabase {
  /**
   * `fn` in one transaction with the context. `options` — isolation and access mode of the
   * transaction, e.g. `repeatable read` + `read only` for reads that must see one snapshot (pull,
   * ADR-0019); by default Postgres' `read committed`.
   */
  withContext<T>(
    ctx: SessionContext,
    fn: (tx: Transaction) => Promise<T>,
    options?: TransactionOptions,
  ): Promise<T>;
  /**
   * Round trip to the server without touching any table (health-check). Rejects if the server is
   * unreachable or does not answer within `timeoutMs` once connected. Waiting for a connection is
   * bounded by `connectionTimeoutMillis` of the pool config.
   */
  ping(timeoutMs?: number): Promise<void>;
  close(): Promise<void>;
}

/** Isolation level and access mode of a `withContext` transaction. */
export interface TransactionOptions {
  isolationLevel?: "read committed" | "repeatable read" | "serializable";
  accessMode?: "read only" | "read write";
}

/** `config` must connect as `sfa_app` (DATABASE_URL_APP). */
export function createAppDatabase(config: ConnectionConfig, options?: PoolOptions): AppDatabase {
  const { pool, db } = openPool(config, options);
  return {
    withContext(ctx, fn, options) {
      const settings = contextSettings(ctx);
      return db.transaction(async (tx) => {
        for (const [name, value] of settings) {
          await tx.execute(sql`select set_config(${name}, ${value}, true)`);
        }
        return fn(tx);
      }, options);
    },
    async ping(timeoutMs = 2_000) {
      // `query_timeout` (client-side read timeout) is supported per query by pg but missing from
      // the QueryConfig type.
      const query: QueryConfig & { query_timeout: number } = {
        text: "select 1",
        query_timeout: timeoutMs,
      };
      await pool.query(query);
    },
    close: () => pool.end(),
  };
}
