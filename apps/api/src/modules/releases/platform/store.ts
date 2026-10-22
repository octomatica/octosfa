// Table `app_release` through the sfa_platform pool (task 7.6, ADR-0069 п. 7): a platform table
// shared by every client, without tenant or RLS context. Nothing else in the API touches it.
import { and, appRelease, eq, sql } from "@sfa/db";
import type { PlatformDatabase, Transaction } from "@sfa/db/platform";

export type { PlatformDatabase };

export type AppPlatform = (typeof appRelease.$inferSelect)["platforms"][number];
export type AppReleaseStatus = (typeof appRelease.$inferSelect)["status"];

export interface ReleaseRow {
  id: string;
  version: string;
  build: number;
  platforms: AppPlatform[];
  status: AppReleaseStatus;
  /** `YYYY-MM-DD`. */
  releasedAt: string | null;
  notes: string;
  minSupported: boolean;
  playStoreUrl: string | null;
  appStoreUrl: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** The fields Platform admin enters (ADR-0069 п. 15). */
export type ReleaseFields = Omit<ReleaseRow, "id" | "createdAt" | "updatedAt">;

const columns = {
  id: appRelease.id,
  version: appRelease.version,
  build: appRelease.build,
  platforms: appRelease.platforms,
  status: appRelease.status,
  releasedAt: appRelease.releasedAt,
  notes: appRelease.notes,
  minSupported: appRelease.minSupported,
  playStoreUrl: appRelease.playStoreUrl,
  appStoreUrl: appRelease.appStoreUrl,
  createdAt: appRelease.createdAt,
  updatedAt: appRelease.updatedAt,
};

/** Every release; the table holds one row per version ever built, so it stays small. */
export function listReleases(db: PlatformDatabase): Promise<ReleaseRow[]> {
  return db.transaction((tx) => tx.select(columns).from(appRelease));
}

/**
 * Takes the flag `min_supported` off every other row before the row is written: the partial unique
 * index allows one flagged row at any moment of the transaction (ADR-0069 п. 15).
 */
async function clearOtherMinimum(tx: Transaction, keep: string | undefined) {
  await tx
    .update(appRelease)
    .set({ minSupported: false, updatedAt: new Date() })
    .where(
      keep === undefined
        ? eq(appRelease.minSupported, true)
        : and(eq(appRelease.minSupported, true), sql`${appRelease.id} <> ${keep}`),
    );
}

/**
 * Inserts a release. Rejects with the unique violation `app_release_version_unique` or
 * `app_release_build_unique` if the version or the build is taken.
 */
export async function insertRelease(
  db: PlatformDatabase,
  fields: ReleaseFields,
): Promise<ReleaseRow> {
  return db.transaction(async (tx) => {
    if (fields.minSupported) await clearOtherMinimum(tx, undefined);
    const [row] = await tx.insert(appRelease).values(fields).returning(columns);
    if (!row) throw new Error("app_release insert returned no row");
    return row;
  });
}

/**
 * Applies `change` to the release read under `FOR UPDATE`, if `check` accepts the merged fields;
 * `undefined` — no such release. Rejects with a unique violation as {@link insertRelease}.
 */
export async function updateRelease<R>(
  db: PlatformDatabase,
  id: string,
  change: Partial<ReleaseFields>,
  check: (merged: ReleaseFields, current: ReleaseRow) => R | undefined,
): Promise<{ row: ReleaseRow } | { refused: R } | undefined> {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select(columns)
      .from(appRelease)
      .where(eq(appRelease.id, id))
      .for("update");
    if (!current) return undefined;
    const { id: _, createdAt: __, updatedAt: ___, ...fields } = current;
    const merged = { ...fields, ...change };
    const refused = check(merged, current);
    if (refused !== undefined) return { refused };
    if (merged.minSupported && !current.minSupported) await clearOtherMinimum(tx, id);
    const [row] = await tx
      .update(appRelease)
      .set({ ...change, updatedAt: new Date() })
      .where(eq(appRelease.id, id))
      .returning(columns);
    if (!row) throw new Error("app_release update returned no row");
    return { row };
  });
}
