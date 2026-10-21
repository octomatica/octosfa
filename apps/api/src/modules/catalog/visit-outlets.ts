// What visit acceptance (`visits`, ADR-0017) needs from the catalog, read inside its transaction
// of the sfa_app pool with the project context: RLS hides outlets of other projects.
import { and, assignment, eq, inArray, outlet, type Transaction } from "@sfa/db";

/** What visit acceptance reads of the outlet of a visit. */
export interface VisitOutlet {
  /** Gives the local date (ADR-0003). */
  timezone: string;
  /** Position and geofence radius: the distance of the visit start (ADR-0040 п. 5). */
  latitude: number | null;
  longitude: number | null;
  geofenceRadiusM: number | null;
}

/** The outlet of a visit, active or not. */
export async function findOutlet(
  tx: Transaction,
  outletId: string,
): Promise<VisitOutlet | undefined> {
  const [row] = await tx
    .select({
      timezone: outlet.timezone,
      latitude: outlet.latitude,
      longitude: outlet.longitude,
      geofenceRadiusM: outlet.geofenceRadiusM,
    })
    .from(outlet)
    .where(eq(outlet.id, outletId));
  return row;
}

/**
 * Whether the outlet is or was assigned to the user (ADR-0017 п. 2): a visit made offline before
 * the assignment was removed is still accepted.
 */
export async function wasAssigned(
  tx: Transaction,
  outletId: string,
  userId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: assignment.id })
    .from(assignment)
    .where(and(eq(assignment.outletId, outletId), eq(assignment.userId, userId)))
    .limit(1);
  return rows.length > 0;
}

/** What the admin list and card of visits show about an outlet (task 1.11). */
export interface OutletSummary {
  id: string;
  externalCode: string;
  name: string;
  address: string | null;
  city: string | null;
  timezone: string;
  /** false — deactivated: kept for what refers to it, offered for nothing new (tasks, ADR-0054). */
  active: boolean;
}

/** Outlets of the project among `ids`, active or not (a visit keeps its deactivated outlet). */
export async function describeOutlets(
  tx: Transaction,
  ids: readonly string[],
): Promise<OutletSummary[]> {
  if (ids.length === 0) return [];
  return tx
    .select({
      id: outlet.id,
      externalCode: outlet.externalCode,
      name: outlet.name,
      address: outlet.address,
      city: outlet.city,
      timezone: outlet.timezone,
      active: outlet.active,
    })
    .from(outlet)
    .where(inArray(outlet.id, [...ids]));
}
