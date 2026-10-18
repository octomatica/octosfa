// Meaning of the columns of an outlet file (task 1.5, RFC-0 «Справочники проекта», ADR-0003).
// Known columns are fields of the outlet; any other column is an extra attribute
// (`outlet_attribute`) named by its header. Pure: no database, the time zone of the coordinates and
// the check against tzdata come later (service.ts).
import type { Table } from "./table.ts";
import { FileError } from "./table.ts";

/** Known columns in the order of the file template. Headers match ignoring case and spaces. */
export const OUTLET_COLUMNS = [
  "external_code",
  "name",
  "address",
  "city",
  "region",
  "chain",
  "channel",
  "latitude",
  "longitude",
  "geofence_radius_m",
  "timezone",
  "active",
] as const;

export type OutletColumn = (typeof OUTLET_COLUMNS)[number];

const REQUIRED: readonly OutletColumn[] = ["external_code", "name"];

export const TEXT_FIELDS = ["address", "city", "region", "chain", "channel"] as const;
type TextField = (typeof TEXT_FIELDS)[number];

/** Codes of row errors; the admin shows them with the row number. */
export type RowErrorCode =
  | "required"
  | "duplicate_code"
  | "invalid_number"
  | "invalid_coordinates"
  | "invalid_radius"
  | "invalid_timezone"
  | "invalid_active"
  | "too_long";

export interface RowError {
  row: number;
  /** Header of the column as written in the file; absent for an error of the whole row. */
  column?: string;
  code: RowErrorCode;
  message: string;
}

/** An outlet as the file describes it. `undefined` — the column is not in the file: keep as is. */
export interface OutletInput {
  row: number;
  externalCode: string;
  name: string;
  /** `null` — empty cell: the field is cleared. */
  text: Partial<Record<TextField, string | null>>;
  /** Absent if neither column is in the file; `null` — both cells empty. */
  coordinates?: { latitude: number; longitude: number } | null;
  geofenceRadiusM?: number | null;
  /**
   * Value of the `timezone` column. Absent column — the stored zone is kept unless the coordinates
   * change; `null` (empty cell) — computed again from the coordinates or the project (ADR-0003).
   */
  timezone?: string | null;
  active?: boolean;
  /** Values by attribute key; `null` — empty cell: the attribute is removed from the outlet. */
  attributes: Record<string, string | null>;
}

export interface OutletRows {
  outlets: OutletInput[];
  /** Extra columns: key and display name (the header, trimmed). */
  attributes: { key: string; name: string }[];
  errors: RowError[];
}

/** Longest text value of a cell: a code, a name or an address, not a document. */
export const MAX_TEXT = 500;

const normalise = (header: string) => header.trim().toLowerCase().replace(/\s+/g, "_");

const KNOWN = new Map<string, OutletColumn>(OUTLET_COLUMNS.map((c) => [c, c]));

const TRUE = new Set(["true", "1", "yes", "y", "да"]);
const FALSE = new Set(["false", "0", "no", "n", "нет"]);

/** A decimal number; a comma is accepted as the decimal separator (Excel with a comma locale). */
function parseNumber(value: string): number | undefined {
  const s = value.replace(",", ".");
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return undefined;
  return Number(s);
}

interface ColumnMap {
  known: Map<OutletColumn, number>;
  extra: { index: number; key: string; name: string }[];
}

function mapColumns(header: string[]): ColumnMap {
  const known = new Map<OutletColumn, number>();
  const extra: ColumnMap["extra"] = [];
  const seen = new Set<string>();
  header.forEach((raw, index) => {
    const name = raw.trim();
    if (name === "") return; // a column without a header carries nothing we could name
    const column = KNOWN.get(normalise(name));
    const id = column ?? name;
    if (seen.has(id)) throw new FileError(`Column «${name}» appears twice in the first row`);
    seen.add(id);
    if (column) known.set(column, index);
    else if (name.length > MAX_TEXT) throw new FileError("A column name is too long");
    else extra.push({ index, key: name, name });
  });
  const missing = REQUIRED.filter((c) => !known.has(c));
  if (missing.length > 0) {
    throw new FileError(`Required columns are missing: ${missing.join(", ")}`);
  }
  return { known, extra };
}

/**
 * Outlets of the file and the errors of its rows. A row with an error is skipped as a whole; the
 * other rows are imported. Throws `FileError` if the header does not allow reading any row.
 */
export function outletRows(table: Table): OutletRows {
  const columns = mapColumns(table.header);
  const outlets: OutletInput[] = [];
  const errors: RowError[] = [];
  const codes = new Map<string, number>();
  const headerOf = (c: OutletColumn) => table.header[columns.known.get(c) ?? -1]?.trim() ?? c;

  for (const { row, cells } of table.rows) {
    const rowErrors: RowError[] = [];
    const fail = (column: OutletColumn | string, code: RowErrorCode, message: string) => {
      const header = (OUTLET_COLUMNS as readonly string[]).includes(column)
        ? headerOf(column as OutletColumn)
        : column;
      rowErrors.push({ row, column: header, code, message });
    };
    const cell = (c: OutletColumn): string | undefined => {
      const index = columns.known.get(c);
      return index === undefined ? undefined : (cells[index] ?? "").trim();
    };
    const text = (c: OutletColumn): string | undefined => {
      const value = cell(c);
      if (value !== undefined && value.length > MAX_TEXT) {
        fail(c, "too_long", `At most ${MAX_TEXT} characters`);
      }
      return value;
    };

    const externalCode = text("external_code") ?? "";
    const name = text("name") ?? "";
    if (externalCode === "") fail("external_code", "required", "The outlet code is required");
    if (name === "") fail("name", "required", "The outlet name is required");
    if (externalCode !== "") {
      const first = codes.get(externalCode);
      if (first !== undefined) {
        fail("external_code", "duplicate_code", `The same code is already in row ${first}`);
      } else codes.set(externalCode, row);
    }

    const outlet: OutletInput = { row, externalCode, name, text: {}, attributes: {} };
    for (const field of TEXT_FIELDS) {
      const value = text(field);
      if (value !== undefined) outlet.text[field] = value === "" ? null : value;
    }

    const lat = cell("latitude");
    const lon = cell("longitude");
    if (lat !== undefined || lon !== undefined) {
      const latitude = lat ? parseNumber(lat) : undefined;
      const longitude = lon ? parseNumber(lon) : undefined;
      if (!lat && !lon) outlet.coordinates = null;
      else if (lat && latitude === undefined) fail("latitude", "invalid_number", "Not a number");
      else if (lon && longitude === undefined) fail("longitude", "invalid_number", "Not a number");
      else if (latitude === undefined || longitude === undefined) {
        fail(
          lat ? "longitude" : "latitude",
          "invalid_coordinates",
          "Latitude and longitude go together: fill both or neither",
        );
      } else if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
        fail(
          Math.abs(latitude) > 90 ? "latitude" : "longitude",
          "invalid_coordinates",
          "Latitude is from -90 to 90, longitude from -180 to 180",
        );
      } else outlet.coordinates = { latitude, longitude };
    }

    const radius = cell("geofence_radius_m");
    if (radius !== undefined) {
      const value = radius === "" ? null : parseNumber(radius);
      if (value === null) outlet.geofenceRadiusM = null;
      else if (value === undefined || !Number.isInteger(value) || value <= 0 || value > 100_000) {
        fail("geofence_radius_m", "invalid_radius", "A whole number of metres, from 1 to 100000");
      } else outlet.geofenceRadiusM = value;
    }

    const timezone = cell("timezone");
    if (timezone !== undefined) outlet.timezone = timezone === "" ? null : timezone;

    const active = cell("active")?.toLowerCase();
    if (active) {
      if (TRUE.has(active)) outlet.active = true;
      else if (FALSE.has(active)) outlet.active = false;
      else fail("active", "invalid_active", "Use true or false");
    }

    for (const { index, key } of columns.extra) {
      const value = (cells[index] ?? "").trim();
      if (value.length > MAX_TEXT) fail(key, "too_long", `At most ${MAX_TEXT} characters`);
      outlet.attributes[key] = value === "" ? null : value;
    }

    if (rowErrors.length > 0) errors.push(...rowErrors);
    else outlets.push(outlet);
  }
  return {
    outlets,
    attributes: columns.extra.map(({ key, name }) => ({ key, name })),
    errors,
  };
}
