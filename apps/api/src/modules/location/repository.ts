// Table `location_point` (ADR-0124 п. 8): written by the mobile batch, read by «Карта дня». Every
// query runs in the caller's transaction of the sfa_app pool with the project context (RLS).
import { and, asc, eq, locationPoint, sql, type Transaction } from "@sfa/db";

/** A point to store: the user and project come from the token, never from the body. */
export interface NewPoint {
  id: string;
  tenantId: string;
  projectId: string;
  userId: string;
  source: string;
  lat: number;
  lon: number;
  accuracyM: number;
  /** On the server clock (ADR-0124 п. 7). */
  measuredAt: Date;
  clockSkewMs: number;
  visitId: string | null;
}

/**
 * Stores the points; a UUID that is there already (a repeat of a batch, or twice in one batch) is
 * left as it is (ADR-0124 п. 6). Returns how many were new.
 */
export async function insertPoints(tx: Transaction, points: readonly NewPoint[]): Promise<number> {
  if (points.length === 0) return 0;
  const rows = await tx
    .insert(locationPoint)
    .values(points.map((p) => ({ ...p })))
    .onConflictDoNothing({ target: locationPoint.id })
    .returning({ id: locationPoint.id });
  return rows.length;
}

/** A point of «Карта дня». */
export interface DayPoint {
  id: string;
  source: string;
  lat: number;
  lon: number;
  accuracyM: number;
  measuredAt: Date;
  visitId: string | null;
}

/**
 * Up to `limit` points of a staff member measured on `date` (`YYYY-MM-DD`) of `timezone`, by time
 * of measurement.
 */
export async function dayPoints(
  tx: Transaction,
  projectId: string,
  userId: string,
  date: string,
  timezone: string,
  limit: number,
): Promise<DayPoint[]> {
  const from = sql`(${date}::date)::timestamp AT TIME ZONE ${timezone}`;
  const to = sql`(${date}::date + 1)::timestamp AT TIME ZONE ${timezone}`;
  return tx
    .select({
      id: locationPoint.id,
      source: locationPoint.source,
      lat: locationPoint.lat,
      lon: locationPoint.lon,
      accuracyM: locationPoint.accuracyM,
      measuredAt: locationPoint.measuredAt,
      visitId: locationPoint.visitId,
    })
    .from(locationPoint)
    .where(
      and(
        eq(locationPoint.projectId, projectId),
        eq(locationPoint.userId, userId),
        sql`${locationPoint.measuredAt} >= ${from}`,
        sql`${locationPoint.measuredAt} < ${to}`,
      ),
    )
    .orderBy(asc(locationPoint.measuredAt), asc(locationPoint.id))
    .limit(limit);
}
