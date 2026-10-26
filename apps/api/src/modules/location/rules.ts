// Which points of a batch the API stores (ADR-0124 п. 6, 7): a point with impossible values is
// skipped alone, never the whole batch — the phone deletes the batch on 200 and a repeat would not
// make it better. The database checks the same ranges (L.2), but one failing row there would fail
// the whole insert.
import { LOCATION_SOURCES } from "@sfa/db";

/** A measurement later than the device clock of its request by more than this is skipped. */
export const FUTURE_TOLERANCE_MS = 10 * 60_000;

/**
 * An accuracy worse than this is no location: skipped. It also keeps the value inside `real` of
 * the column, whose range a JSON number can leave (1e300 would fail the whole insert).
 */
export const MAX_ACCURACY_M = 1_000_000;

/** A finer accuracy is stored as 0: below `real` precision of Postgres a value is refused. */
export const MIN_ACCURACY_M = 0.001;

/** A point as the phone sends it, the times already parsed. */
export interface PointInput {
  id: string;
  source: string;
  lat: number;
  lon: number;
  accuracyM: number;
  /** Device clock at the measurement. */
  measuredAt: Date;
  visitId: string | null;
}

/** Why a point is skipped; only counted and logged, never with the point. */
export type SkipReason = "source" | "coordinates" | "accuracy" | "future" | "expired";

export interface Bounds {
  /** Device clock of the request (`X-Device-Time`). */
  deviceTime: Date;
  /** Device clock minus server clock of the request, ms (RFC-1 «Время»). */
  clockSkewMs: number;
  /** Server time before which a corrected measurement is past the term of the project. */
  oldest: Date;
}

const SOURCES: readonly string[] = LOCATION_SOURCES;

/** `undefined` — store the point; otherwise why it is skipped. */
export function skipReason(point: PointInput, bounds: Bounds): SkipReason | undefined {
  if (!SOURCES.includes(point.source)) return "source";
  if (!(Math.abs(point.lat) <= 90 && Math.abs(point.lon) <= 180)) return "coordinates";
  if (!(point.accuracyM >= 0 && point.accuracyM <= MAX_ACCURACY_M)) return "accuracy";
  if (point.measuredAt.getTime() > bounds.deviceTime.getTime() + FUTURE_TOLERANCE_MS) {
    return "future";
  }
  if (correctedTime(point.measuredAt, bounds.clockSkewMs) < bounds.oldest) return "expired";
  return undefined;
}

/** The measurement on the server clock (ADR-0124 п. 7). */
export const correctedTime = (measuredAt: Date, clockSkewMs: number): Date =>
  new Date(measuredAt.getTime() - clockSkewMs);

/** The accuracy to store: sub-millimetre values (`real` refuses the tiniest) become 0. */
export const storedAccuracy = (accuracyM: number): number =>
  accuracyM < MIN_ACCURACY_M ? 0 : accuracyM;
