// Org structure of a project (RFC-0 «кому подчиняется», ADR-0050 п. 2, ADR-0051 п. 1, 5): the
// subtree of a supervisor, the lock that puts changes of a project's structure in a row, and the
// cycle check. Everything runs in the caller's transaction of the sfa_app pool with the context of
// the project's tenant (`project_membership` is a tenant-level table, ADR-0008).
import { sql, type Transaction } from "@sfa/db";

/** Text of the advisory lock key of the project's org structure. */
const orgLockKey = (projectId: string) => `org:${projectId}`;

/**
 * Takes the lock of the project's org structure until the transaction ends (ADR-0051 п. 5): a
 * change of a supervisor or a role waits for another one in the same project, so that two of them
 * cannot build a cycle together. The first action of such a transaction.
 */
export async function lockOrg(tx: Transaction, projectId: string): Promise<void> {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtextextended(${orgLockKey(projectId)}, 0))`,
  );
}

/**
 * The user and everyone who reports to them directly or through other supervisors, at any depth
 * (Г1); deactivated users included. Empty if the user is not a member of the project. `UNION`
 * stops on a repeated row, so even broken data cannot loop.
 */
export async function subtree(
  tx: Transaction,
  projectId: string,
  userId: string,
): Promise<string[]> {
  const { rows } = await tx.execute<{ user_id: string }>(sql`
    WITH RECURSIVE team(user_id) AS (
      SELECT user_id FROM project_membership WHERE project_id = ${projectId} AND user_id = ${userId}
      UNION
      SELECT m.user_id
        FROM project_membership m
        JOIN team t ON m.supervisor_id = t.user_id
       WHERE m.project_id = ${projectId}
    )
    SELECT user_id FROM team ORDER BY user_id`);
  return rows.map((r) => r.user_id);
}

/**
 * Whether `supervisorId` as the supervisor of `memberId` closes a cycle: the supervisor is the
 * member or someone of the member's subtree. `supervisorOf` — the current supervisor of each member
 * of the project (`null` — none). Pure, for the service and its unit test.
 */
export function closesCycle(
  supervisorOf: ReadonlyMap<string, string | null>,
  memberId: string,
  supervisorId: string,
): boolean {
  const seen = new Set<string>();
  for (let at: string | null | undefined = supervisorId; at; at = supervisorOf.get(at)) {
    if (at === memberId) return true;
    if (seen.has(at)) return false;
    seen.add(at);
  }
  return false;
}
