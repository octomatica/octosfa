// What the mobile pull (`sync`, ADR-0019) needs from the catalog, read inside its snapshot
// transaction of the sfa_app pool with the project context: RLS hides other projects' rows.
import { and, asc, assignment, eq, gt, inArray, outlet, sql, type Transaction } from "@sfa/db";

/** An outlet of stream `outlets` (ADR-0019 п. 5) with its `change_seq`. */
export interface SyncOutletRow {
  id: string;
  externalCode: string;
  name: string;
  /** Name for customers (RFC-7 «Данные»): order PDF; empty — use `name`. */
  publicName: string | null;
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
  /**
   * In the scope of the user themself (ADR-0056 п. 3): their active assignment or their own planned
   * visit. A supervisor's team outlets come with `false`.
   */
  own: boolean;
  changeSeq: number;
}

/**
 * Whose outlets (ADR-0041 п. 3, ADR-0056 п. 3): the users and the outlets of their active planned
 * visits in the device window. A field worker — only themself; a supervisor — their team too.
 */
export interface OutletScopeOf {
  userIds: readonly string[];
  planOutletIds: readonly string[];
}

/** `outlet.id IN (ids)`; `false` for no ids. */
const amongIds = (ids: readonly string[]) =>
  ids.length === 0 ? sql`false` : inArray(outlet.id, [...ids]);

/** An active assignment of the outlet to one of `userIds`, or the outlet among `planOutletIds`. */
const inScope = (of: OutletScopeOf) =>
  sql`(EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outlet.id}
    AND ${inArray(assignment.userId, [...of.userIds])} AND ${assignment.active})
    OR ${amongIds(of.planOutletIds)})`;

/**
 * Up to `limit` outlets of `scope` and `change_seq` above `afterSeq`, in `change_seq` order: an
 * active assignment of one of its users, or one of its `planOutletIds` — outlets of their planned
 * visits in the device window (ADR-0041 п. 3). Deactivated outlets are included
 * (`active = false`); `own` — the outlet is also in `own`, the scope of the user themself.
 */
export async function outletPage(
  tx: Transaction,
  scope: OutletScopeOf,
  own: OutletScopeOf,
  afterSeq: number,
  limit: number,
): Promise<SyncOutletRow[]> {
  const rows = await tx
    .select({
      id: outlet.id,
      externalCode: outlet.externalCode,
      name: outlet.name,
      publicName: outlet.publicName,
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
      own: sql<boolean>`${inScope(own)}`,
      changeSeq: outlet.changeSeq,
    })
    .from(outlet)
    .where(and(gt(outlet.changeSeq, afterSeq), inScope(scope)))
    .orderBy(asc(outlet.changeSeq))
    .limit(limit);
  return rows.map((r) => ({ ...r, attributes: r.attributes as Record<string, string> }));
}

/**
 * The outlet scope of `scope` (ADR-0019 п. 3, ADR-0041 п. 3): `assignments` — the greatest
 * `change_seq` of its users' assignments in the project, active and removed (0 — none ever);
 * assignments are never deleted and every change takes a greater number, so any assignment or
 * removal changes it. `planned` — the sorted outlets among `planOutletIds` without an active
 * assignment of its users: they are in the scope only through the plan.
 */
export async function outletScope(
  tx: Transaction,
  scope: OutletScopeOf,
): Promise<{ assignments: number; planned: string[] }> {
  const userIds = [...scope.userIds];
  if (userIds.length === 0) return { assignments: 0, planned: [...scope.planOutletIds].sort() };
  const [row] = await tx
    .select({ seq: sql<string | null>`max(${assignment.changeSeq})` })
    .from(assignment)
    .where(inArray(assignment.userId, userIds));
  const assignments = row?.seq == null ? 0 : Number(row.seq);
  if (scope.planOutletIds.length === 0) return { assignments, planned: [] };
  const assigned = await tx
    .select({ id: assignment.outletId })
    .from(assignment)
    .where(
      and(
        inArray(assignment.userId, userIds),
        eq(assignment.active, true),
        inArray(assignment.outletId, [...scope.planOutletIds]),
      ),
    );
  const ids = new Set(assigned.map((r) => r.id));
  return { assignments, planned: scope.planOutletIds.filter((id) => !ids.has(id)).sort() };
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

/**
 * The outlets of `scope`, sorted: an active assignment of one of its users or one of its
 * `planOutletIds` (the same rule as {@link outletPage}), deactivated outlets included.
 */
export async function outletIds(tx: Transaction, scope: OutletScopeOf): Promise<string[]> {
  const rows = await tx
    .select({ id: outlet.id })
    .from(outlet)
    .where(inScope(scope))
    .orderBy(asc(outlet.id));
  return rows.map((r) => r.id);
}
