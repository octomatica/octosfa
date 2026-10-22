// The theme choice: System follows the OS, the choice survives a reload, the script in index.html
// applies it before the first paint.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Change = (event: { matches: boolean }) => void;

/** A system that prefers `dark`, with a switch to change it while the page is open. */
function system(dark: boolean) {
  const listeners = new Set<Change>();
  const query = {
    get matches() {
      return dark;
    },
    addEventListener: (_: string, l: Change) => listeners.add(l),
    removeEventListener: (_: string, l: Change) => listeners.delete(l),
  };
  // A new object on each call, as in browsers.
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return dark;
    },
    addEventListener: query.addEventListener,
    removeEventListener: query.removeEventListener,
  }));
  return Object.assign(
    (next: boolean) => {
      dark = next;
      for (const l of listeners) l({ matches: next });
    },
    { listeners },
  );
}

/** The module as on a fresh page load. */
const load = async () => {
  vi.resetModules();
  return import("./preference");
};

const isDark = () => document.documentElement.classList.contains("dark");

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});
afterEach(() => vi.unstubAllGlobals());

describe("theme choice", () => {
  it("follows the system by default, also when it changes", async () => {
    const setSystem = system(true);
    const { useTheme } = await load();
    expect(isDark()).toBe(true);
    const { result, unmount } = renderHook(() => useTheme());
    expect(result.current).toEqual({ preference: "system", resolved: "dark" });
    act(() => setSystem(false));
    expect(result.current.resolved).toBe("light");
    expect(isDark()).toBe(false);
    unmount();
    expect(setSystem.listeners.size).toBe(0);
  });

  it("keeps Light or Dark over the system and across a reload", async () => {
    system(false);
    const first = await load();
    const { result } = renderHook(() => first.useTheme());
    act(() => first.setThemePreference("dark"));
    expect(result.current).toEqual({ preference: "dark", resolved: "dark" });
    expect(isDark()).toBe(true);
    expect(localStorage.getItem(first.THEME_KEY)).toBe("dark");

    document.documentElement.className = "";
    const reloaded = await load();
    expect(isDark()).toBe(true);
    act(() => reloaded.setThemePreference("system"));
    expect(isDark()).toBe(false);
    expect(localStorage.getItem(reloaded.THEME_KEY)).toBeNull();
  });

  it("takes a choice made in another tab", async () => {
    system(false);
    const { useTheme, THEME_KEY } = await load();
    const { result } = renderHook(() => useTheme());
    act(() => {
      localStorage.setItem(THEME_KEY, "dark");
      window.dispatchEvent(new StorageEvent("storage", { key: THEME_KEY }));
    });
    expect(result.current.preference).toBe("dark");
    expect(isDark()).toBe(true);
  });

  it("ignores an unknown stored value and works without storage", async () => {
    system(true);
    localStorage.setItem("sfa.theme", "purple");
    let m = await load();
    expect(isDark()).toBe(true);
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    m = await load();
    act(() => m.setThemePreference("light"));
    expect(isDark()).toBe(false);
    vi.restoreAllMocks();
  });
});

describe("the script of index.html", () => {
  const html = readFileSync(join(__dirname, "../../index.html"), "utf8");
  const script = /<script id="theme-init">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? "";
  const run = () => new Function(script)();

  it.each([
    [null, true, true],
    [null, false, false],
    ["light", true, false],
    ["dark", false, true],
  ])("stored %s, system dark %s → dark %s", async (stored, systemDark, dark) => {
    const { THEME_KEY } = await load();
    document.documentElement.className = "";
    system(systemDark);
    if (stored) localStorage.setItem(THEME_KEY, stored);
    run();
    expect(isDark()).toBe(dark);
  });
});
