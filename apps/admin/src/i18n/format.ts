// Dates and numbers in the language of the interface (ADR-0094 п. 4): `Intl` with the locale of the
// chosen language instead of a fixed `en-GB`.
import { currentLocale, type Locale } from "./locale";

const INTL: Record<Locale, string> = { en: "en-GB", ru: "ru-RU" };

/** The `Intl` locale of the interface: `en-GB` or `ru-RU`. */
export const intlLocale = (): string => INTL[currentLocale()];
