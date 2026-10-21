// Outlets a task can be set at in the admin app (`tasks`, task 4.9, ADR-0057 п. 2), read inside
// the caller's transaction of the sfa_app pool with the project context: RLS hides other projects.
import { and, assignment, eq, inArray, outlet, type SQL, sql, type Transaction } from "@sfa/db";

/** An active outlet with the field workers of its active assignment, oldest assignment first. */
export interface TaskOutlet {
  id: string;
  externalCode: string;
  name: string;
  address: string | null;
  city: string | null;
  assigneeIds: string[];
}

export interface TaskOutletFilter {
  /** Part of the code, name, address or city, ignoring case. */
  search?: string | undefined;
  outletId?: string | undefined;
  /**
   * Only outlets assigned to one of these users, and only them in `assigneeIds` (the subtree of a
   * supervisor); `undefined` — every active outlet with every assignee.
   */
  assignedTo?: readonly string[] | undefined;
  limit: number;
}

/** `%`, `_` and `\` of the search text match themselves. */
const likePattern = (text: string) => `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** Active outlets of the project by `filter`, by code. */
export async function taskOutletPage(
  tx: Transaction,
  filter: TaskOutletFilter,
): Promise<TaskOutlet[]> {
  const team = filter.assignedTo;
  if (team !== undefined && team.length === 0) return [];
  const conditions: (SQL | undefined)[] = [eq(outlet.active, true)];
  const search = filter.search?.trim();
  if (search) {
    const pattern = likePattern(search);
    conditions.push(
      sql`(${outlet.externalCode} ILIKE ${pattern} OR ${outlet.name} ILIKE ${pattern}
        OR ${outlet.address} ILIKE ${pattern} OR ${outlet.city} ILIKE ${pattern})`,
    );
  }
  if (filter.outletId !== undefined) conditions.push(eq(outlet.id, filter.outletId));
  if (team !== undefined) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outlet.id}
        AND ${assignment.active} AND ${inArray(assignment.userId, [...team])})`,
    );
  }
  const rows = await tx
    .select({
      id: outlet.id,
      externalCode: outlet.externalCode,
      name: outlet.name,
      address: outlet.address,
      city: outlet.city,
    })
    .from(outlet)
    .where(and(...conditions))
    .orderBy(outlet.externalCode, outlet.id)
    .limit(filter.limit);
  if (rows.length === 0) return [];
  const assigned = await tx
    .select({ outletId: assignment.outletId, userId: assignment.userId })
    .from(assignment)
    .where(
      and(
        inArray(
          assignment.outletId,
          rows.map((r) => r.id),
        ),
        eq(assignment.active, true),
        team === undefined ? undefined : inArray(assignment.userId, [...team]),
      ),
    )
    .orderBy(assignment.createdAt, assignment.id);
  return rows.map((r) => ({
    ...r,
    assigneeIds: assigned.filter((a) => a.outletId === r.id).map((a) => a.userId),
  }));
}
