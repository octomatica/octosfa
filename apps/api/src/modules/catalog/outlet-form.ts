// An outlet created or changed in the admin form (task 3.5, RFC-0 «Справочники проекта», ADR-0034
// п. 5): the request turned into the same `OutletInput` an import row gives, so `mergeOutlet` applies
// the same rules (time zone of ADR-0003, attributes, activity). Pure: the code being taken and the
// time zone being in tzdata are checked in the transaction (service.ts).

import { messages } from "../../i18n/index.ts";
import { hasIanaShape } from "../projects/index.ts";
import { OUTLET_COLUMNS, type OutletInput, TEXT_FIELDS } from "./outlet-rows.ts";
import type { StoredOutlet } from "./repository.ts";
import { normaliseHeader } from "./rows.ts";

/**
 * Fields of the request. Left out — kept as stored (a new outlet: empty); `null` or an empty text —
 * cleared. `timezone`: left out — kept unless the coordinates change, `null` — by the coordinates or
 * the project's (ADR-0003). `attributes` — the whole set: a stored key left out is removed.
 */
export interface OutletFields {
  external_code?: string | undefined;
  name?: string | undefined;
  public_name?: string | null | undefined;
  address?: string | null | undefined;
  city?: string | null | undefined;
  region?: string | null | undefined;
  chain?: string | null | undefined;
  channel?: string | null | undefined;
  latitude?: number | null | undefined;
  longitude?: number | null | undefined;
  geofence_radius_m?: number | null | undefined;
  timezone?: string | null | undefined;
  attributes?: Record<string, string> | undefined;
  active?: boolean | undefined;
}

export type OutletEdit =
  | { ok: true; externalCode: string; input: OutletInput }
  /** `message` starts with the path of the field (`body/latitude …`), as Zod errors do. */
  | { ok: false; message: string };

const STANDARD = new Set<string>(OUTLET_COLUMNS);

const refuse = (field: string, text: string) =>
  ({ ok: false, message: `body/${field} ${text}` }) as const;

/** What the request changes in `stored` (a new outlet if undefined), or why it cannot. */
export function outletEdit(stored: StoredOutlet | undefined, fields: OutletFields): OutletEdit {
  const externalCode = (fields.external_code ?? stored?.externalCode ?? "").trim();
  if (externalCode === "") return refuse("external_code", messages().catalog.outletCodeRequired);
  const name = (fields.name ?? stored?.name ?? "").trim();
  if (name === "") return refuse("name", messages().catalog.outletNameRequired);

  const input: OutletInput = { row: 0, externalCode, name, text: {}, attributes: {} };
  if (fields.public_name !== undefined) input.publicName = fields.public_name?.trim() || null;
  for (const field of TEXT_FIELDS) {
    const value = fields[field];
    if (value !== undefined) input.text[field] = value?.trim() || null;
  }

  const { latitude, longitude } = fields;
  if (latitude !== undefined || longitude !== undefined) {
    if (latitude == null && longitude == null) input.coordinates = null;
    else if (latitude == null || longitude == null) {
      return refuse(
        latitude == null ? "latitude" : "longitude",
        messages().catalog.coordinatesTogether,
      );
    } else input.coordinates = { latitude, longitude };
  }

  if (fields.geofence_radius_m !== undefined) input.geofenceRadiusM = fields.geofence_radius_m;

  if (fields.timezone !== undefined) {
    const zone = fields.timezone?.trim() || null;
    if (zone !== null && !hasIanaShape(zone)) {
      return refuse("timezone", messages().common.notIanaZone);
    }
    input.timezone = zone;
  }

  if (fields.active !== undefined) input.active = fields.active;

  if (fields.attributes !== undefined) {
    for (const key of Object.keys(stored?.attributes ?? {})) input.attributes[key] = null;
    const seen = new Set<string>();
    for (const [raw, value] of Object.entries(fields.attributes)) {
      const key = raw.trim();
      if (key === "") return refuse("attributes", messages().catalog.attributeNeedsName);
      if (seen.has(key)) return refuse("attributes", messages().catalog.attributeTwice(key));
      // As in a file: a known column is a field of the outlet, never an attribute.
      if (STANDARD.has(normaliseHeader(key))) {
        return refuse("attributes", messages().catalog.fieldNotAttribute(key));
      }
      seen.add(key);
      input.attributes[key] = value.trim() || null;
    }
  }
  return { ok: true, externalCode, input };
}

/** Attribute keys the outlet gets a value for: described in `outlet_attribute` like import columns. */
export const filledAttributes = (input: OutletInput) =>
  Object.entries(input.attributes)
    .filter(([, value]) => value !== null)
    .map(([key]) => ({ key, name: key }));
