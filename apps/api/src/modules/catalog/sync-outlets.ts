// What the mobile pull (`sync`, ADR-0019) needs from the catalog, read inside its snapshot
// transaction of the sfa_app pool with the project context: RLS hides other projects' rows.
import { and, asc, assignment, eq, gt, outlet, sql, type Transaction } from "@sfa/db";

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

/**
 * Up to `limit` outlets with an active assignment of the user and `change_seq` above `afterSeq`,
 * in `change_seq` order. Deactivated outlets are included (`active = false`).
 */
export async function outletPage(
  tx: Transaction,
  userId: string,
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
        sql`EXISTS (SELECT 1 FROM ${assignment} WHERE ${assignment.outletId} = ${outlet.id}
          AND ${assignment.userId} = ${userId} AND ${assignment.active})`,
      ),
    )
    .orderBy(asc(outlet.changeSeq))
    .limit(limit);
  return rows.map((r) => ({ ...r, attributes: r.attributes as Record<string, string> }));
}

/**
 * Fingerprint of the user's outlet scope (ADR-0019 п. 3): the greatest `change_seq` of their
 * assignments in the project, active and removed; 0 — they never had one. Assignments are never
 * deleted and every change takes a greater number, so any assignment or removal changes it.
 */
export async function outletScope(tx: Transaction, userId: string): Promise<number> {
  const [row] = await tx
    .select({ seq: sql<string | null>`max(${assignment.changeSeq})` })
    .from(assignment)
    .where(eq(assignment.userId, userId));
  return row?.seq == null ? 0 : Number(row.seq);
}
