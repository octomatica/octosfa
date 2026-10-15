// Field rules of the create forms. They mirror the request schemas of contracts/openapi/admin.yaml
// (validation.test.ts checks the limits against the file); the API stays the authority.

/** `maxLength` of client and project names in admin.yaml. */
export const NAME_MAX_LENGTH = 200;

export function validateName(value: string): string | undefined {
  const name = value.trim();
  if (name.length === 0) return "Name is required";
  if (name.length > NAME_MAX_LENGTH) return `Name must be at most ${NAME_MAX_LENGTH} characters`;
  return undefined;
}

/**
 * IANA time zones this browser knows (the list of the time zone field). The browser lists only
 * canonical regional zones: `UTC` and the browser's own zone are added so the default is valid.
 */
export function knownTimeZones(): readonly string[] {
  const zones = new Set(Intl.supportedValuesOf("timeZone"));
  zones.add("UTC");
  zones.add(browserTimeZone());
  return [...zones].sort();
}

/** The browser's own time zone: the default of a new project. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The time zone must be picked from the list (ADR-0003: an IANA name). The API checks it again
 * against the tzdata of Postgres and may still refuse a name the browser knows.
 */
export function validateTimeZone(value: string, known: readonly string[]): string | undefined {
  const zone = value.trim();
  if (zone.length === 0) return "Time zone is required";
  if (!known.includes(zone)) return "Choose an IANA time zone from the list, e.g. Europe/Warsaw";
  return undefined;
}
