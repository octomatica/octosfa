// Pool of the narrow `sfa_platform` role (ADR-0001), exported only as `@sfa/db/platform`.
// Allowed importers: `auth` and the platform part of `projects` in apps/api — enforced by the
// `noRestrictedImports` rule in biome.json. Adding an importer is a sensitive change.
import { type ConnectionConfig, openPool, type PoolOptions, type Transaction } from "./pool.ts";

export interface PlatformDatabase {
  transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** `config` must connect as `sfa_platform` (DATABASE_URL_PLATFORM). */
export function createPlatformDatabase(
  config: ConnectionConfig,
  options?: PoolOptions,
): PlatformDatabase {
  const { pool, db } = openPool(config, options);
  return {
    transaction: (fn) => db.transaction(fn),
    close: () => pool.end(),
  };
}

export type { Transaction } from "./pool.ts";
