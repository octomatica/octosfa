// The user menu: the e-mail, the theme switch System / Light / Dark and the language switch
// System / English / Русский that are kept, «What OctoSFA can do», «Sign out».
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { LANGUAGE_KEY, setLanguagePreference } from "@/i18n/locale";
import { THEME_KEY } from "@/theme/preference";
import { UserMenu } from "./user-menu";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
  setLanguagePreference("system");
});

/** The menu in a router of two screens: `/` with the menu and `/features`. */
async function renderMenu(onSignOut: () => void = () => {}) {
  const root = createRootRoute({
    component: () => <UserMenu email="admin@example.test" onSignOut={onSignOut} />,
  });
  const features = createRoute({ getParentRoute: () => root, path: "/features" });
  const history = createMemoryHistory({ initialEntries: ["/"] });
  const router = createRouter({ routeTree: root.addChildren([features]), history });
  render(<RouterProvider router={router} />);
  await screen.findByRole("button", { name: /^User menu/ });
  return history;
}

const theme = (name: string) =>
  within(screen.getByRole("group", { name: "Theme" })).getByRole<HTMLInputElement>("radio", {
    name,
  });

test("switches the theme and keeps the choice", async () => {
  await renderMenu();
  await userEvent.click(screen.getByRole("button", { name: "User menu, admin@example.test" }));
  expect(theme("System").checked).toBe(true);

  await userEvent.click(theme("Dark"));
  expect(theme("Dark").checked).toBe(true);
  expect(document.documentElement.classList.contains("dark")).toBe(true);
  expect(localStorage.getItem(THEME_KEY)).toBe("dark");

  await userEvent.click(theme("Light"));
  expect(document.documentElement.classList.contains("dark")).toBe(false);
  expect(localStorage.getItem(THEME_KEY)).toBe("light");

  await userEvent.click(theme("System"));
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
});

test("switches the language at once and keeps the choice (R-2)", async () => {
  await renderMenu();
  await userEvent.click(screen.getByRole("button", { name: "User menu, admin@example.test" }));
  const language = within(screen.getByRole("group", { name: "Language" }));
  expect(language.getByRole<HTMLInputElement>("radio", { name: "System" }).checked).toBe(true);

  await userEvent.click(language.getByRole("radio", { name: "Русский" }));
  expect(localStorage.getItem(LANGUAGE_KEY)).toBe("ru");
  expect(document.documentElement.lang).toBe("ru");
  // The menu itself is now in Russian.
  const russian = within(screen.getByRole("group", { name: "Язык" }));
  expect(russian.getByRole<HTMLInputElement>("radio", { name: "Русский" }).checked).toBe(true);
  expect(screen.getByRole("button", { name: "Выйти" })).toBeTruthy();

  await userEvent.click(russian.getByRole("radio", { name: "Системный" }));
  expect(localStorage.getItem(LANGUAGE_KEY)).toBeNull();
  expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  act(() => setLanguagePreference("system"));
});

test("signs out and closes on Escape or a click outside", async () => {
  const onSignOut = vi.fn();
  await renderMenu(onSignOut);
  const toggle = screen.getByRole("button", { name: /^User menu/ });

  await userEvent.click(toggle);
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("region", { name: "User menu" })).toBeNull();

  await userEvent.click(toggle);
  await userEvent.click(document.body);
  expect(screen.queryByRole("region", { name: "User menu" })).toBeNull();

  await userEvent.click(toggle);
  expect(screen.getByRole("region", { name: "User menu" })).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(onSignOut).toHaveBeenCalledOnce();
});

test("leads to the showcase and closes (issue 398)", async () => {
  const history = await renderMenu();
  await userEvent.click(screen.getByRole("button", { name: /^User menu/ }));
  await userEvent.click(screen.getByRole("link", { name: "What OctoSFA can do" }));
  expect(history.location.pathname).toBe("/features");
  expect(screen.queryByRole("region", { name: "User menu" })).toBeNull();
});
