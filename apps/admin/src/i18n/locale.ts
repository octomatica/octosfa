// The language of the interface (ADR-0094 п. 1): System follows the browser, English and Русский
// fix one. The choice is kept in the browser, like the theme; nothing is stored on the server.
import { useSyncExternalStore } from "react";

export type Locale = "en" | "ru";
export type LanguagePreference = "system" | Locale;

export const LANGUAGE_PREFERENCES: readonly LanguagePreference[] = ["system", "en", "ru"];

/** Key in localStorage. */
export const LANGUAGE_KEY = "sfa.language";

function isPreference(value: unknown): value is LanguagePreference {
  return LANGUAGE_PREFERENCES.includes(value as LanguagePreference);
}

function readPreference(): LanguagePreference {
  try {
    const value = localStorage.getItem(LANGUAGE_KEY);
    return isPreference(value) ? value : "system";
  } catch {
    // Storage can be off (private mode, policies): the browser's language then.
    return "system";
  }
}

/** The first language of the browser that we have; none — English (R-8). */
export function systemLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const primary = tag.toLowerCase().split("-")[0];
    if (primary === "ru" || primary === "en") return primary;
  }
  return "en";
}

const browserLanguages = (): readonly string[] => {
  // Unit tests of plain functions run without a browser.
  if (typeof navigator === "undefined") return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language];
};

export function resolveLocale(
  preference: LanguagePreference,
  languages: readonly string[],
): Locale {
  return preference === "system" ? systemLocale(languages) : preference;
}

const listeners = new Set<() => void>();
let state = { preference: readPreference(), locale: "en" as Locale };

function apply(preference: LanguagePreference) {
  const locale = resolveLocale(preference, browserLanguages());
  if (typeof document !== "undefined") document.documentElement.lang = locale;
  if (preference !== state.preference || locale !== state.locale) {
    state = { preference, locale };
    for (const listener of listeners) listener();
  }
}

const onLanguageChange = () => apply(state.preference);
// Another tab changed the choice.
const onStorage = (event: StorageEvent) => {
  if (event.key === LANGUAGE_KEY || event.key === null) apply(readPreference());
};

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    window.addEventListener("languagechange", onLanguageChange);
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener("languagechange", onLanguageChange);
      window.removeEventListener("storage", onStorage);
    }
  };
}

const getState = () => state;

/** Saves the choice and applies it at once. */
export function setLanguagePreference(preference: LanguagePreference) {
  try {
    if (preference === "system") localStorage.removeItem(LANGUAGE_KEY);
    else localStorage.setItem(LANGUAGE_KEY, preference);
  } catch {
    // Not kept, but applied to this page.
  }
  apply(preference);
}

/** The language of the interface now: for code outside components (formats, request headers). */
export const currentLocale = (): Locale => state.locale;

/** The choice and the language it gives now; re-renders when either changes. */
export function useLanguage(): { preference: LanguagePreference; locale: Locale } {
  return useSyncExternalStore(subscribe, getState);
}

apply(state.preference);
