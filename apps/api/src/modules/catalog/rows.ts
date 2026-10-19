// What every import file of the catalog shares (outlets 1.5, SKU and lists 2.5, ADR-0028): codes
// of row errors, header matching, booleans and the longest cell.

/** Codes of row errors; the admin shows them with the row number. */
export type RowErrorCode =
  | "required"
  | "duplicate_code"
  | "invalid_number"
  | "invalid_coordinates"
  | "invalid_radius"
  | "invalid_timezone"
  | "invalid_active"
  | "too_long"
  | "unknown_product"
  | "unknown_outlet"
  | "unknown_attribute"
  | "outlet_with_attributes";

export interface RowError {
  row: number;
  /** Header of the column as written in the file; absent for an error of the whole row. */
  column?: string;
  code: RowErrorCode;
  message: string;
}

/** Longest text value of a cell: a code, a name or an address, not a document. */
export const MAX_TEXT = 500;

/** A header as the known columns are spelled: case and spaces ignored. */
export const normaliseHeader = (header: string) => header.trim().toLowerCase().replace(/\s+/g, "_");

const TRUE = new Set(["true", "1", "yes", "y", "да"]);
const FALSE = new Set(["false", "0", "no", "n", "нет"]);

/** Value of an `active` cell; `undefined` — not a boolean. */
export function parseBoolean(value: string): boolean | undefined {
  const v = value.trim().toLowerCase();
  if (TRUE.has(v)) return true;
  if (FALSE.has(v)) return false;
  return undefined;
}
