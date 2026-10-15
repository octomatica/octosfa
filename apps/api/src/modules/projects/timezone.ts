// IANA time zone check (ADR-0003): a project's time zone is an IANA identifier, e.g. `Europe/Warsaw`.

/**
 * Shape of an IANA identifier: segments starting with a capital letter (`UTC`, `Europe/Warsaw`,
 * `America/Argentina/Buenos_Aires`, `Etc/GMT+3`). Rules out UTC offsets (`+01:00`), which ICU accepts
 * but which are not zones, and lower-case spellings.
 */
const IANA_SHAPE = /^[A-Z][A-Za-z0-9_+-]*(?:\/[A-Z][A-Za-z0-9_+-]*)*$/;

/** True if `name` is a time zone of the IANA database shipped with the runtime (ICU tzdata). */
export function isIanaTimeZone(name: string): boolean {
  if (!IANA_SHAPE.test(name)) return false;
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat("en", { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return false;
  }
  // ICU ignores case: `Europe/WARSAW` resolves to `Europe/Warsaw`. Only the exact spelling is
  // stored. Different names (`Europe/Kyiv` → `Europe/Kiev`) are IANA links and stay as given.
  return resolved === name || resolved.toLowerCase() !== name.toLowerCase();
}
