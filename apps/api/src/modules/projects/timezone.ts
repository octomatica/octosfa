// IANA time zone check (ADR-0003): a project's time zone is an IANA identifier, e.g. `Europe/Warsaw`.
// Two steps: the shape here (instant 400 for obvious junk), then the exact name in the tzdata of
// Postgres (`pg_timezone_names`, see repository.ts) — the database that computes local dates.

/**
 * Shape of an IANA identifier: segments starting with a capital letter (`UTC`, `Europe/Warsaw`,
 * `America/Argentina/Buenos_Aires`, `Etc/GMT+3`). Rules out UTC offsets (`+01:00`), lower-case
 * spellings and the tzdata helper files (`posixrules`).
 */
const IANA_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)*$/;

/** Names in tzdata that are not time zones. */
const NOT_ZONES = new Set(["Factory"]);

export function hasIanaShape(name: string): boolean {
  return IANA_SHAPE.test(name) && !NOT_ZONES.has(name);
}
