// The outlet form (task 3.5, ADR-0034 п. 5): what the fields hold, their checks and the request the
// form sends. The checks mirror CreateOutletRequest of contracts/openapi/admin.yaml
// (outlet-form.test.ts compares the limits with the file); the API stays the authority.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { ApiError, cannotReach } from "./errors";

type Outlet = components["schemas"]["Outlet"];
type CreateOutletRequest = components["schemas"]["CreateOutletRequestInput"];
type UpdateOutletRequest = components["schemas"]["UpdateOutletRequestInput"];

/** `maxLength` of the text fields of CreateOutletRequest, as of a cell of the outlet file. */
export const OUTLET_TEXT_MAX_LENGTH = 500;
export const RADIUS_MAX_M = 100_000;

export const TEXT_FIELDS = [
  "public_name",
  "address",
  "city",
  "region",
  "chain",
  "channel",
] as const;

export interface AttributeRow {
  /** Stable React key of the row. */
  id: number;
  key: string;
  value: string;
}

/** What the fields hold: text as typed. */
export interface OutletFormValues {
  external_code: string;
  name: string;
  public_name: string;
  address: string;
  city: string;
  region: string;
  chain: string;
  channel: string;
  latitude: string;
  longitude: string;
  geofence_radius_m: string;
  timezone: string;
  attributes: AttributeRow[];
}

export type OutletFormField = Exclude<keyof OutletFormValues, "attributes"> | "attributes";

/** Errors by field; `form` — not about a field. */
export type OutletFormErrors = Partial<Record<OutletFormField | "form", string>>;

const text = (value: string | number | null) => (value === null ? "" : String(value));

/** The fields of a stored outlet, or empty ones for a new outlet. */
export function formValues(outlet?: Outlet): OutletFormValues {
  return {
    external_code: outlet?.external_code ?? "",
    name: outlet?.name ?? "",
    public_name: text(outlet?.public_name ?? null),
    address: text(outlet?.address ?? null),
    city: text(outlet?.city ?? null),
    region: text(outlet?.region ?? null),
    chain: text(outlet?.chain ?? null),
    channel: text(outlet?.channel ?? null),
    latitude: text(outlet?.latitude ?? null),
    longitude: text(outlet?.longitude ?? null),
    geofence_radius_m: text(outlet?.geofence_radius_m ?? null),
    timezone: outlet?.timezone ?? "",
    attributes: Object.entries(outlet?.attributes ?? {}).map(([key, value], id) => ({
      id,
      key,
      value,
    })),
  };
}

/** A decimal number as typed: a comma is a decimal separator too; `undefined` — not a number. */
export function parseDecimal(value: string): number | undefined {
  const s = value.trim().replace(",", ".");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return undefined;
  return Number(s);
}

/** Coordinates of the fields when both are valid numbers in range; else `undefined`. */
export function formCoordinates(
  v: Pick<OutletFormValues, "latitude" | "longitude">,
): { latitude: number; longitude: number } | undefined {
  const latitude = parseDecimal(v.latitude);
  const longitude = parseDecimal(v.longitude);
  if (latitude === undefined || longitude === undefined) return undefined;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return { latitude, longitude };
}

/** The place on OpenStreetMap, to check the coordinates by eye (В5: no map picker in MVP). */
export function osmUrl(latitude: number, longitude: number): string {
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`;
}

/** Known columns of the outlet file (`ImportOutletsRequest`): fields, never attribute names. */
export const STANDARD_FIELDS = [
  "external_code",
  "name",
  ...TEXT_FIELDS,
  "latitude",
  "longitude",
  "geofence_radius_m",
  "timezone",
  "active",
] as const;
const STANDARD = new Set<string>(STANDARD_FIELDS);
const asColumn = (key: string) => key.trim().toLowerCase().replace(/\s+/g, "_");

const IANA_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)*$/;

/** The checks of the form; empty — the request may go. */
export function validateOutletForm(v: OutletFormValues): OutletFormErrors {
  const errors: OutletFormErrors = {};
  const e = t().outlets.errors;
  const tooLong = e.tooLong(OUTLET_TEXT_MAX_LENGTH);
  if (!v.external_code.trim()) errors.external_code = e.codeRequired;
  else if (v.external_code.trim().length > OUTLET_TEXT_MAX_LENGTH) errors.external_code = tooLong;
  if (!v.name.trim()) errors.name = e.nameRequired;
  else if (v.name.trim().length > OUTLET_TEXT_MAX_LENGTH) errors.name = tooLong;
  for (const field of TEXT_FIELDS) {
    if (v[field].trim().length > OUTLET_TEXT_MAX_LENGTH) errors[field] = tooLong;
  }

  const lat = v.latitude.trim();
  const lon = v.longitude.trim();
  const latitude = parseDecimal(lat);
  const longitude = parseDecimal(lon);
  if (lat && latitude === undefined) errors.latitude = e.notNumber;
  else if (latitude !== undefined && Math.abs(latitude) > 90) {
    errors.latitude = e.latitude;
  }
  if (lon && longitude === undefined) errors.longitude = e.notNumber;
  else if (longitude !== undefined && Math.abs(longitude) > 180) {
    errors.longitude = e.longitude;
  }
  if (lat && !lon && !errors.latitude) errors.longitude = e.bothCoordinates;
  if (lon && !lat && !errors.longitude) errors.latitude = e.bothCoordinates;

  const radius = v.geofence_radius_m.trim();
  if (radius) {
    const value = parseDecimal(radius);
    if (value === undefined || !Number.isInteger(value) || value < 1 || value > RADIUS_MAX_M) {
      errors.geofence_radius_m = e.radius(RADIUS_MAX_M);
    }
  }

  const zone = v.timezone.trim();
  if (zone && !IANA_SHAPE.test(zone)) {
    errors.timezone = t().errors.badTimezone;
  }

  const keys = new Set<string>();
  for (const row of v.attributes) {
    const key = row.key.trim();
    if (!key && !row.value.trim()) continue;
    if (!key) errors.attributes = e.attributeName;
    else if (keys.has(key)) errors.attributes = e.attributeTwice(key);
    else if (STANDARD.has(asColumn(key))) {
      errors.attributes = e.attributeIsField(key);
    } else if (
      key.length > OUTLET_TEXT_MAX_LENGTH ||
      row.value.trim().length > OUTLET_TEXT_MAX_LENGTH
    ) {
      errors.attributes = tooLong;
    }
    keys.add(key);
  }
  return errors;
}

const orNull = (value: string) => value.trim() || null;

/** Fields of both requests; the form has checked them (`validateOutletForm`). */
function fields(v: OutletFormValues) {
  const coordinates = formCoordinates(v);
  const radius = v.geofence_radius_m.trim();
  return {
    external_code: v.external_code.trim(),
    name: v.name.trim(),
    public_name: orNull(v.public_name),
    address: orNull(v.address),
    city: orNull(v.city),
    region: orNull(v.region),
    chain: orNull(v.chain),
    channel: orNull(v.channel),
    latitude: coordinates?.latitude ?? null,
    longitude: coordinates?.longitude ?? null,
    geofence_radius_m: radius ? Number(radius) : null,
    // A row without a name is an empty row left in the form.
    attributes: Object.fromEntries(
      v.attributes
        .filter((a) => a.key.trim() && a.value.trim())
        .map((a) => [a.key.trim(), a.value.trim()]),
    ),
  };
}

/** A new outlet; an empty time zone is chosen by the coordinates or the project (ADR-0003). */
export function createRequest(v: OutletFormValues): CreateOutletRequest {
  const zone = v.timezone.trim();
  return { ...fields(v), ...(zone ? { timezone: zone } : {}) };
}

/**
 * The change of `outlet`. The time zone goes only when it was edited: otherwise the API keeps it,
 * or picks it again by new coordinates; emptied — picked by the coordinates or the project.
 */
export function updateRequest(outlet: Outlet, v: OutletFormValues): UpdateOutletRequest {
  const zone = v.timezone.trim();
  return { ...fields(v), ...(zone !== outlet.timezone ? { timezone: zone || null } : {}) };
}

const FIELD_OF_PATH = /^body\/([a-z_]+)\b\s*(.*)$/;

/** A refused save, next to the field it is about (`body/<field> …` of the API). */
export function outletFormErrors(err: unknown): OutletFormErrors {
  if (!(err instanceof ApiError)) return { form: cannotReach() };
  const match = FIELD_OF_PATH.exec(err.message);
  const field = match?.[1] as OutletFormField | undefined;
  if (err.status === 409) return { external_code: t().outlets.errors.codeTaken };
  if (match && field && field in formValues()) return { [field]: match[2] || err.message };
  return { form: err.message };
}
