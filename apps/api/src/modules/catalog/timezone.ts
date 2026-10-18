// Time zone of an outlet by its coordinates (ADR-0003, step 2): an offline table of time zone
// boundaries, no network call. `@photostructure/tz-lookup` (CC0) is coarse near borders (a few
// kilometres); a time zone written in the file always wins over it.
import tzlookup from "@photostructure/tz-lookup";

/** IANA name of the time zone at the point; at sea — an `Etc/GMT±N` zone. */
export function timezoneAt(latitude: number, longitude: number): string {
  return tzlookup(latitude, longitude);
}
