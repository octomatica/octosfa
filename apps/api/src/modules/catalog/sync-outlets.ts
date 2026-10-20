// What the mobile pull (`sync`, ADR-0019) needs from the catalog, read inside its snapshot
// transaction of the sfa_app pool with the project context: RLS hides other projects' rows.
import { and, asc, assignment, eq, gt, inArray, outlet, sql, type Transaction } from "@sfa/db";

/** An outlet of stream `outlets` (ADR-0019 п. 5) with its `change_seq`. */
export interface SyncOutletRow {
  id: string;
  externalCode: string;
  name: string;
  address: string | null;
  city: string | null;
  region: string | null;
  chain: string | null;
  channel: string | null;
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusM: number | null;
  timezone: string;
  /** Values of the extra fields by attribute key, as the import stores them. */
  attributes: Record<string, string>;
  active: boolean;
  changeSeq: number;
}

/** `outlet.id IN (ids)`; `false` for no ids. */
const amongIds = (ids: readonly string[]) =>
  ids.length === 0 ? sql`false` : inArray(outlet.id, [...ids]);

/**
 * Up to `limit` outlets of the user's scope and `change_seq` above `afterSeq`, in `change_seq`
 * order: an active assignment of the user, or one of `planOutletIds` — outlets of the user's
 * planned visits in the device window (ADR-0041 п. 3). Deactivated outlets are included
 * (`active = false`).
 */
export async function outletPage(
  tx: Transaction,
  userId: string,
  planOutletIds: readonly string[],
  afterSeq: number,
  limit: number,
): Promise<SyncOutletRow[]> {
  const rows = await tx
    .select({
      id: outlet.id,
      externalCode: outlet.externalCode,
      name: outlet.name,
      address: outlet.address,
      city: outlet.city,
      region: outlet.region,
      chain: outlet.chain,
      channel: outlet.channel,
      latitude: outlet.latitude,
      longitude: outlet.longitude,
      geofenceRadiusM: outlet.geofenceRadiusM,
      timezone: outlet.timezone,
      attributes: outlet.attributes,
      active: outlet.active,
      changeSeq: outlet.changeSeq,
    })
    .from(outlet)
    .where(
      and(
        gt(outlet.changeSeq, afterSeq),
        sql`(EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outlet.id}
          AND ${assignment.userId} = ${userId} AND ${assignment.active}) OR ${amongIds(planOutletIds)})`,
      ),
    )
    .orderBy(asc(outlet.changeSeq))
    .limit(limit);
  return rows.map((r) => ({ ...r, attributes: r.attributes as Record<string, string> }));
}

/**
 * The user's outlet scope (ADR-0019 п. 3, ADR-0041 п. 3): `assignments` — the greatest
 * `change_seq` of their assignments in the project, active and removed (0 — they never had one);
 * assignments are never deleted and every change takes a greater number, so any assignment or
 * removal changes it. `planned` — the sorted outlets among `planOutletIds` without an active
 * assignment of the user: they are in the scope only through the plan.
 */
export async function outletScope(
  tx: Transaction,
  userId: string,
  planOutletIds: readonly string[],
): Promise<{ assignments: number; planned: string[] }> {
  const [row] = await tx
    .select({ seq: sql<string | null>`max(${assignment.changeSeq})` })
    .from(assignment)
    .where(eq(assignment.userId, userId));
  const assignments = row?.seq == null ? 0 : Number(row.seq);
  if (planOutletIds.length === 0) return { assignments, planned: [] };
  const assigned = await tx
    .select({ id: assignment.outletId })
    .from(assignment)
    .where(
      and(
        eq(assignment.userId, userId),
        eq(assignment.active, true),
        inArray(assignment.outletId, [...planOutletIds]),
      ),
    );
  const ids = new Set(assigned.map((r) => r.id));
  return { assignments, planned: planOutletIds.filter((id) => !ids.has(id)).sort() };
}

/** The deactivated outlets of the project among `ids`, sorted (ADR-0041 п. 2). */
export async function inactiveOutlets(tx: Transaction, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: outlet.id })
    .from(outlet)
    .where(and(eq(outlet.active, false), inArray(outlet.id, [...ids])));
  return rows.map((r) => r.id).sort();
}
