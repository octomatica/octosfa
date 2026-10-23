// Field rules of the create forms. They mirror the request schemas of contracts/openapi/admin.yaml
// (validation.test.ts checks the limits against the file); the API stays the authority.
import { t } from "@/i18n";

/** `maxLength` of client and project names in admin.yaml. */
export const NAME_MAX_LENGTH = 200;

export function validateName(value: string): string | undefined {
  const name = value.trim();
  if (name.length === 0) return t().validation.nameRequired;
  if (name.length > NAME_MAX_LENGTH) return t().validation.nameTooLong(NAME_MAX_LENGTH);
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
 * Shape of an IANA identifier, as the API checks it first (`UTC`, `Europe/Kyiv`, `Etc/GMT+3`):
 * rules out UTC offsets (`+01:00`) and lower-case spellings.
 */
const IANA_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)*$/;

/**
 * The time zone is required and must look like an IANA name (ADR-0003). Whether the zone exists
 * is decided by the API against the tzdata of Postgres: the browser's list (CLDR) misses current
 * IANA names such as `Europe/Kyiv`, so it only suggests values and does not judge them.
 */
export function validateTimeZone(value: string): string | undefined {
  const zone = value.trim();
  if (zone.length === 0) return t().validation.timezoneRequired;
  if (!IANA_SHAPE.test(zone)) return t().errors.badTimezone;
  return undefined;
}

/** `maxLength` and `pattern` of the key of a SKU list in admin.yaml (ADR-0030 п. 2). */
export const LIST_KEY_MAX_LENGTH = 64;
export const LIST_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

/** The key a visit template refers to (`repeat.product_list`): required, a config key. */
export function validateListKey(value: string): string | undefined {
  const key = value.trim();
  if (key.length === 0) return t().validation.keyRequired;
  if (key.length > LIST_KEY_MAX_LENGTH) return t().validation.keyTooLong(LIST_KEY_MAX_LENGTH);
  if (!LIST_KEY_PATTERN.test(key)) return t().validation.keyPattern;
  return undefined;
}
