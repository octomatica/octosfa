import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.ts";

export type Database = NodePgDatabase<typeof schema>;
/** Transaction handle passed to callbacks of `withContext` / `transaction`. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

/** Connection settings: a URL or node-postgres pool options. */
export type ConnectionConfig = string | pg.PoolConfig;

export function openPool(config: ConnectionConfig): { pool: pg.Pool; db: Database } {
  const pool = new pg.Pool(typeof config === "string" ? { connectionString: config } : config);
  // An idle connection dropped by the server (restart, failover, admin kill) is emitted here;
  // without a listener it would crash the process. The pool already discards that connection and
  // the next query opens a new one, failing on its own if the server is still unreachable.
  pool.on("error", () => {});
  return { pool, db: drizzle(pool, { schema }) };
}
