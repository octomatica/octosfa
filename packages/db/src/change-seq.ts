// Order of `change_seq` (ADR-0019 п. 1): writes to the synchronisable tables of one project take
// their numbers one transaction after another, under a transaction-level advisory lock. The trigger
// `sfa_set_change_seq` (migration 0011) takes the same lock before `nextval`.
import { sql } from "drizzle-orm";
import type { Transaction } from "./pool.ts";

/** Text of the advisory lock key; the trigger hashes the same text with `hashtextextended(…, 0)`. */
export const changeSeqLockKey = (projectId: string) => `change_seq:${projectId}`;

/**
 * Takes the `change_seq` lock of the project until the transaction ends. Writers of synchronisable
 * tables call it as the first action of their transaction, so that they never hold other locks
 * while waiting for it; taking it again in the same transaction costs nothing.
 */
export async function lockChangeSeq(tx: Transaction, projectId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${changeSeqLockKey(projectId)}, 0))`,
  );
}

/**
 * Takes the same key shared until the transaction ends (ADR-0039 п. 6): readers that must not
 * interleave with a writer of the project's synchronisable tables (visit acceptance reading the plan)
 * wait for it, and it waits for them, but they never wait for each other.
 */
export async function lockChangeSeqShared(tx: Transaction, projectId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock_shared(hashtextextended(${changeSeqLockKey(projectId)}, 0))`,
  );
}
