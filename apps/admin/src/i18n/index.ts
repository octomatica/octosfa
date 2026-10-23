// The catalog of interface texts (ADR-0094 п. 4): `en` is the source, `ru` has the same shape —
// a missing or extra key fails `tsc`. Components take texts with `useT()`, other code with `t()`.
import { en, type Messages } from "./en";
import { currentLocale, type Locale, useLanguage } from "./locale";
import { ru } from "./ru";

export type { Messages } from "./en";

const CATALOGS: Record<Locale, Messages> = { en, ru };

/** Texts of the current language, for code outside components. */
export const t = (): Messages => CATALOGS[currentLocale()];

/** Texts of the current language; re-renders when the language changes. */
export function useT(): Messages {
  return CATALOGS[useLanguage().locale];
}
