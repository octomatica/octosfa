// The language of the interface (ADR-0094 п. 1): System follows the browser, a choice is kept in
// the browser and applied at once, another tab's choice too.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { intlLocale } from "./format";
import { t, useT } from "./index";
import {
  currentLocale,
  LANGUAGE_KEY,
  resolveLocale,
  setLanguagePreference,
  systemLocale,
  useLanguage,
} from "./locale";

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  setLanguagePreference("system");
});

test("System takes the first browser language we have; none — English (R-8)", () => {
  expect(systemLocale(["ru-RU", "en-US"])).toBe("ru");
  expect(systemLocale(["pl-PL", "RU", "en"])).toBe("ru");
  expect(systemLocale(["en-GB", "ru"])).toBe("en");
  expect(systemLocale(["pl-PL", "de"])).toBe("en");
  expect(systemLocale([])).toBe("en");
  expect(resolveLocale("system", ["ru"])).toBe("ru");
  expect(resolveLocale("en", ["ru"])).toBe("en");
  expect(resolveLocale("ru", ["en"])).toBe("ru");
});

test("a choice is applied at once and kept; System forgets it (R-2)", () => {
  const { result } = renderHook(() => ({ language: useLanguage(), texts: useT() }));
  expect(result.current.language).toEqual({ preference: "system", locale: "en" });

  act(() => setLanguagePreference("ru"));
  expect(result.current.language).toEqual({ preference: "ru", locale: "ru" });
  expect(result.current.texts.nav.projects).toBe("Проекты");
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe("ru");
  expect(document.documentElement.lang).toBe("ru");
  expect(currentLocale()).toBe("ru");
  expect(t().nav.help).toBe("Справка");
  expect(intlLocale()).toBe("ru-RU");

  act(() => setLanguagePreference("system"));
  expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
  expect(result.current.language.locale).toBe("en");
  expect(intlLocale()).toBe("en-GB");
});

test("follows the browser's language and another tab's choice", () => {
  const { result } = renderHook(() => useLanguage());
  const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["ru-RU"]);
  act(() => {
    window.dispatchEvent(new Event("languagechange"));
  });
  expect(result.current.locale).toBe("ru");
  languages.mockReturnValue(["en-US"]);

  localStorage.setItem(LANGUAGE_KEY, "ru");
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: LANGUAGE_KEY }));
  });
  expect(result.current).toEqual({ preference: "ru", locale: "ru" });

  localStorage.setItem(LANGUAGE_KEY, "nonsense");
  act(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: null }));
  });
  expect(result.current).toEqual({ preference: "system", locale: "en" });
});

test("works when storage is off", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("denied");
  });
  const { result } = renderHook(() => useLanguage());
  act(() => setLanguagePreference("ru"));
  expect(result.current.locale).toBe("ru");
});
