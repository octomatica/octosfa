import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.ts";

export type Database = NodePgDatabase<typeof schema>;
/** Transaction handle passed to callbacks of `withContext` / `transaction`. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Connection settings: a URL or node-postgres pool options. */
export type ConnectionConfig = string | pg.PoolConfig;

export interface PoolOptions {
  /**
   * An idle connection was dropped by the server (restart, failover, admin kill). The pool has
   * already discarded it; the next query opens a new one. Meant for a log line.
   */
  onError?: (err: Error) => void;
}

export function openPool(
  config: ConnectionConfig,
  options: PoolOptions = {},
): { pool: pg.Pool; db: Database } {
  const pool = new pg.Pool(typeof config === "string" ? { connectionString: config } : config);
  // Always listened to: an `error` event without a listener would crash the process.
  pool.on("error", (err) => options.onError?.(err));
  return { pool, db: drizzle(pool, { schema }) };
}
