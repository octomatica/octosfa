// What an import row changes in an outlet (task 1.5): upsert by `external_code`, a column missing
// from the file keeps the stored value, an empty cell clears it. An unchanged outlet is not written
// at all: every write moves its `change_seq` and sends it to the devices again (RFC-1).
import type { OutletInput } from "./outlet-rows.ts";
import { TEXT_FIELDS } from "./outlet-rows.ts";

/** Stored fields of an outlet that the import writes. */
export interface OutletValues {
  name: string;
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
  attributes: Record<string, string>;
  active: boolean;
}

/**
 * Time zone of the outlet (ADR-0003): from the file; else by the coordinates; else the project's.
 */
export type TimezoneResolver = (
  fromFile: string | undefined,
  coordinates: { latitude: number; longitude: number } | null,
) => string;

/** Values of the outlet after the row: a new one if `stored` is undefined. */
export function mergeOutlet(
  stored: OutletValues | undefined,
  input: OutletInput,
  timezone: TimezoneResolver,
): OutletValues {
  const text = Object.fromEntries(
    TEXT_FIELDS.map((f) => [
      f,
      input.text[f] === undefined ? (stored?.[f] ?? null) : input.text[f],
    ]),
  ) as Pick<OutletValues, (typeof TEXT_FIELDS)[number]>;
  const coordinates =
    input.coordinates !== undefined
      ? input.coordinates
      : stored?.latitude != null && stored.longitude != null
        ? { latitude: stored.latitude, longitude: stored.longitude }
        : null;
  const attributes = { ...(stored?.attributes ?? {}) };
  for (const [key, value] of Object.entries(input.attributes)) {
    if (value === null) delete attributes[key];
    else attributes[key] = value;
  }
  return {
    name: input.name,
    publicName: input.publicName === undefined ? (stored?.publicName ?? null) : input.publicName,
    ...text,
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    geofenceRadiusM:
      input.geofenceRadiusM === undefined
        ? (stored?.geofenceRadiusM ?? null)
        : input.geofenceRadiusM,
    timezone:
      stored && input.timezone === undefined && sameCoordinates(stored, coordinates)
        ? stored.timezone
        : timezone(input.timezone ?? undefined, coordinates),
    attributes,
    active: input.active ?? stored?.active ?? true,
  };
}

const sameCoordinates = (stored: OutletValues, c: { latitude: number; longitude: number } | null) =>
  stored.latitude === (c?.latitude ?? null) && stored.longitude === (c?.longitude ?? null);

const VALUE_KEYS: readonly (keyof OutletValues)[] = [
  "name",
  "publicName",
  ...TEXT_FIELDS,
  "latitude",
  "longitude",
  "geofenceRadiusM",
  "timezone",
  "attributes",
  "active",
];

/**
 * Whether two outlets have the same values; other fields (id, code) are not compared, attribute
 * order does not matter.
 */
export function sameOutlet(a: OutletValues, b: OutletValues): boolean {
  return VALUE_KEYS.every((k) =>
    k === "attributes" ? sameAttributes(a.attributes, b.attributes) : a[k] === b[k],
  );
}

function sameAttributes(a: Record<string, string>, b: Record<string, string>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}
