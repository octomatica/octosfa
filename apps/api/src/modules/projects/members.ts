// Memberships of one project with the names of their accounts, for the user screens (task 4.2,
// ADR-0051). Runs in the caller's transaction of the sfa_app pool with the tenant context: RLS hides
// other tenants, `user` is visible only for members of the context tenant (ADR-0001, ADR-0008).
import {
  and,
  eq,
  isNotNull,
  isNull,
  projectMembership,
  type SQL,
  sql,
  type Transaction,
  user,
} from "@sfa/db";
import type { MembershipRole } from "../auth/index.ts";
import { chatRoster } from "../chat/index.ts";
import { reportsOutbox } from "../reports/index.ts";

export interface MemberRow {
  id: string;
  email: string;
  name: string;
  role: MembershipRole;
  supervisorId: string | null;
  /** «Может создавать заказы» (RFC-7, ADR-0127 п. 3); only a field worker has it (ADR-0135). */
  canOrder: boolean;
  deactivatedAt: Date | null;
  /** When the user joined the project. */
  createdAt: Date;
}

export interface MemberFilter {
  role?: MembershipRole | undefined;
  /** A supervisor's id, or `none` — members without a supervisor. */
  supervisorId?: string | undefined;
  status?: "active" | "deactivated" | undefined;
}

const memberColumns = {
  id: user.id,
  email: user.email,
  name: user.name,
  role: projectMembership.role,
  supervisorId: projectMembership.supervisorId,
  canOrder: projectMembership.canOrder,
  deactivatedAt: user.deactivatedAt,
  createdAt: projectMembership.createdAt,
};

/** The name of a member of the context project by an SQL expression of the user id (see `OrgStructure`). */
export const memberNameSql = (userId: SQL): SQL =>
  sql`(SELECT u.name FROM ${projectMembership} pm JOIN ${user} u ON u.id = pm.user_id
        WHERE pm.project_id = sfa_current_project_id() AND pm.user_id = ${userId})`;

/** Members of the project, by name. */
export function listMembers(
  tx: Transaction,
  projectId: string,
  filter: MemberFilter = {},
): Promise<MemberRow[]> {
  const supervisor =
    filter.supervisorId === "none"
      ? isNull(projectMembership.supervisorId)
      : filter.supervisorId
        ? eq(projectMembership.supervisorId, filter.supervisorId)
        : undefined;
  const status =
    filter.status === "active"
      ? isNull(user.deactivatedAt)
      : filter.status === "deactivated"
        ? isNotNull(user.deactivatedAt)
        : undefined;
  return tx
    .select(memberColumns)
    .from(projectMembership)
    .innerJoin(user, eq(user.id, projectMembership.userId))
    .where(
      and(
        eq(projectMembership.projectId, projectId),
        filter.role ? eq(projectMembership.role, filter.role) : undefined,
        supervisor,
        status,
      ),
    )
    .orderBy(user.name, user.id);
}

/** One member of the project; with `lock`, the membership row stays locked until the end of `tx`. */
export async function getMember(
  tx: Transaction,
  projectId: string,
  userId: string,
  options: { lock?: boolean } = {},
): Promise<MemberRow | undefined> {
  const query = tx
    .select(memberColumns)
    .from(projectMembership)
    .innerJoin(user, eq(user.id, projectMembership.userId))
    .where(and(eq(projectMembership.projectId, projectId), eq(projectMembership.userId, userId)));
  const [row] = options.lock ? await query.for("update", { of: projectMembership }) : await query;
  return row;
}

/** The supervisor of every member of the project (`null` — none): input of the cycle check. */
export async function supervisorsOf(
  tx: Transaction,
  projectId: string,
): Promise<Map<string, string | null>> {
  const rows = await tx
    .select({ userId: projectMembership.userId, supervisorId: projectMembership.supervisorId })
    .from(projectMembership)
    .where(eq(projectMembership.projectId, projectId));
  return new Map(rows.map((r) => [r.userId, r.supervisorId]));
}

/** `false` — the user is already a member of the project (any role): nothing is changed. */
export async function insertMember(
  tx: Transaction,
  member: {
    tenantId: string;
    projectId: string;
    userId: string;
    role: MembershipRole;
    supervisorId: string | null;
    canOrder?: boolean | undefined;
  },
): Promise<boolean> {
  const rows = await tx
    .insert(projectMembership)
    .values(member)
    .onConflictDoNothing({ target: [projectMembership.projectId, projectMembership.userId] })
    .returning({ id: projectMembership.id });
  if (rows.length > 0) {
    await reportsOutbox.enqueue(tx, { kind: "member_changed", userIds: [member.userId] });
    await syncChats(tx, member.projectId, [member.userId]);
  }
  return rows.length > 0;
}

export async function updateMember(
  tx: Transaction,
  projectId: string,
  userId: string,
  change: { role: MembershipRole; supervisorId: string | null; canOrder: boolean },
): Promise<void> {
  await tx
    .update(projectMembership)
    .set({ ...change, updatedAt: sql`now()` })
    .where(and(eq(projectMembership.projectId, projectId), eq(projectMembership.userId, userId)));
  await reportsOutbox.enqueue(tx, { kind: "member_changed", userIds: [userId] });
  await syncChats(tx, projectId, [userId]);
}

/**
 * Moves the direct reports of `supervisorId` to `to` (`null` — no supervisor) before the
 * supervisor's role changes (ADR-0051 п. 6); returns the ids of the moved members, sorted.
 */
export async function moveReports(
  tx: Transaction,
  projectId: string,
  supervisorId: string,
  to: string | null,
): Promise<string[]> {
  const rows = await tx
    .update(projectMembership)
    .set({ supervisorId: to, updatedAt: sql`now()` })
    .where(
      and(
        eq(projectMembership.projectId, projectId),
        eq(projectMembership.supervisorId, supervisorId),
      ),
    )
    .returning({ userId: projectMembership.userId });
  await reportsOutbox.enqueue(tx, { kind: "member_changed", userIds: rows.map((r) => r.userId) });
  await syncChats(
    tx,
    projectId,
    rows.map((r) => r.userId),
  );
  return rows.map((r) => r.userId).sort();
}

export async function deleteMember(
  tx: Transaction,
  projectId: string,
  userId: string,
): Promise<void> {
  await tx
    .delete(projectMembership)
    .where(and(eq(projectMembership.projectId, projectId), eq(projectMembership.userId, userId)));
  // ADR-0062 п. 3: the member stays in `dim_user` with `is_member = false`.
  await reportsOutbox.enqueue(tx, { kind: "member_changed", userIds: [userId] });
  await syncChats(tx, projectId, [userId]);
}

/**
 * The team chats and «Announcements» follow the memberships (ADR-0100 п. 4, ADR-0102 п. 4): every
 * write above hands the people it changed to `chat`, in the same transaction.
 */
async function syncChats(
  tx: Transaction,
  projectId: string,
  userIds: readonly string[],
): Promise<void> {
  if (userIds.length === 0) return;
  const people = [];
  for (const id of userIds) {
    const m = await getMember(tx, projectId, id);
    people.push(m ?? { id, role: null, supervisorId: null });
  }
  await chatRoster.sync(tx, projectId, people);
}
