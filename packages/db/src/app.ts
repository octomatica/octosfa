import { sql } from "drizzle-orm";
import { contextSettings, type SessionContext } from "./context.ts";
import { type ConnectionConfig, openPool, type Transaction } from "./pool.ts";

/**
 * Pool of the `sfa_app` role. Every query runs inside `withContext`: there is no way to query
 * without a transaction context, and a query without tenant context sees no client rows.
 */
export interface AppDatabase {
  withContext<T>(ctx: SessionContext, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  /** Round trip to the server without touching any table (health-check). Rejects if unreachable. */
  ping(): Promise<void>;
  close(): Promise<void>;
}

/** `config` must connect as `sfa_app` (DATABASE_URL_APP). */
export function createAppDatabase(config: ConnectionConfig): AppDatabase {
  const { pool, db } = openPool(config);
  return {
    withContext(ctx, fn) {
      const settings = contextSettings(ctx);
      return db.transaction(async (tx) => {
        for (const [name, value] of settings) {
          await tx.execute(sql`select set_config(${name}, ${value}, true)`);
        }
        return fn(tx);
      });
    },
    async ping() {
      await db.execute(sql`select 1`);
    },
    close: () => pool.end(),
  };
}
