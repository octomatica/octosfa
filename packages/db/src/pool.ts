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
  return { pool, db: drizzle(pool, { schema }) };
}
