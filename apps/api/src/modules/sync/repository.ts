// `user_sync_state` (ADR-0050 п. 5): the time of each user's last pull, owned by `sync`. Runs in
// the caller's transaction of the sfa_app pool with the project context (RLS of the project level).
import { inArray, type SQL, sql, type Transaction, userSyncState } from "@sfa/db";
import type { MobileContext } from "../auth/index.ts";

/**
 * Notes a served pull (ADR-0056 п. 6). Never moves the time back: of two pulls finishing out of
 * order, the later one stays.
 */
export async function notePull(tx: Transaction, ctx: MobileContext, at: Date): Promise<void> {
  await tx
    .insert(userSyncState)
    .values({
      tenantId: ctx.tenantId,
      projectId: ctx.projectId,
      userId: ctx.userId,
      lastPullAt: at,
    })
    .onConflictDoUpdate({
      target: [userSyncState.projectId, userSyncState.userId],
      set: { lastPullAt: sql`excluded.last_pull_at`, updatedAt: sql`now()` },
      setWhere: sql`${userSyncState.lastPullAt} < excluded.last_pull_at`,
    });
}

/** The last pull of each of `userIds` in the project; a user who never pulled is missing. */
export async function lastPulls(
  tx: Transaction,
  userIds: readonly string[],
): Promise<Map<string, Date>> {
  if (userIds.length === 0) return new Map();
  const rows = await tx
    .select({ userId: userSyncState.userId, lastPullAt: userSyncState.lastPullAt })
    .from(userSyncState)
    .where(inArray(userSyncState.userId, [...userIds]));
  return new Map(rows.map((r) => [r.userId, r.lastPullAt]));
}

/**
 * The last pull of the user in the column `userId` of the caller's query, as a correlated
 * subquery (reports, ADR-0065 п. 3): the caller's query runs with the project context.
 */
export function lastPullAtOf(userId: SQL): SQL {
  return sql`(SELECT ${userSyncState.lastPullAt} FROM ${userSyncState} WHERE ${userSyncState.projectId} = sfa_current_project_id() AND ${userSyncState.userId} = ${userId})`;
}
