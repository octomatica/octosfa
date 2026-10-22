// The user's choice of theme (RFC-4): System follows the OS, Light and Dark fix one. The choice is
// kept in the browser; the script in index.html applies it before the first paint with the same
// key and class, this module keeps it applied afterwards.
import { useSyncExternalStore } from "react";
import type { ResolvedTheme } from "./tokens";

export type ThemePreference = "system" | "light" | "dark";

export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];

/** Key in localStorage; the script in index.html reads the same one. */
export const THEME_KEY = "sfa.theme";

const DARK_QUERY = "(prefers-color-scheme: dark)";

function isPreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference);
}

function readPreference(): ThemePreference {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return isPreference(value) ? value : "system";
  } catch {
    // Storage can be off (private mode, policies): the system theme then.
    return "system";
  }
}

function systemDark(): boolean {
  return systemQuery?.matches ?? false;
}

export function resolveTheme(preference: ThemePreference, dark: boolean): ResolvedTheme {
  if (preference === "system") return dark ? "dark" : "light";
  return preference;
}

const listeners = new Set<() => void>();
let state = { preference: readPreference(), resolved: "light" as ResolvedTheme };

function apply(preference: ThemePreference) {
  const resolved = resolveTheme(preference, systemDark());
  document.documentElement.classList.toggle("dark", resolved === "dark");
  if (preference !== state.preference || resolved !== state.resolved) {
    state = { preference, resolved };
    for (const listener of listeners) listener();
  }
}

// One MediaQueryList: matchMedia returns a new object on each call, so a listener added to one
// could not be removed from another.
const systemQuery = typeof window.matchMedia === "function" ? window.matchMedia(DARK_QUERY) : null;

const onSystemChange = () => apply(state.preference);
// Another tab changed the choice.
const onStorage = (event: StorageEvent) => {
  if (event.key === THEME_KEY || event.key === null) apply(readPreference());
};

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    systemQuery?.addEventListener("change", onSystemChange);
    window.addEventListener("storage", onStorage);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      systemQuery?.removeEventListener("change", onSystemChange);
      window.removeEventListener("storage", onStorage);
    }
  };
}

const getState = () => state;

/** Saves the choice and applies it at once. */
export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, preference);
  } catch {
    // Not kept, but applied to this page.
  }
  apply(preference);
}

/** The choice and the theme it gives now; re-renders when either changes. */
export function useTheme(): { preference: ThemePreference; resolved: ResolvedTheme } {
  return useSyncExternalStore(subscribe, getState);
}

apply(state.preference);
