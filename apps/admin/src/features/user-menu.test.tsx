// The user menu: the e-mail, the theme switch System / Light / Dark that is kept, «Sign out».
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { THEME_KEY } from "@/theme/preference";
import { UserMenu } from "./user-menu";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.className = "";
});

test("switches the theme and keeps the choice", async () => {
  render(<UserMenu email="admin@example.test" onSignOut={() => {}} />);
  await userEvent.click(screen.getByRole("button", { name: "User menu, admin@example.test" }));
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "System" }).checked).toBe(true);

  await userEvent.click(screen.getByRole<HTMLInputElement>("radio", { name: "Dark" }));
  expect(screen.getByRole<HTMLInputElement>("radio", { name: "Dark" }).checked).toBe(true);
  expect(document.documentElement.classList.contains("dark")).toBe(true);
  expect(localStorage.getItem(THEME_KEY)).toBe("dark");

  await userEvent.click(screen.getByRole<HTMLInputElement>("radio", { name: "Light" }));
  expect(document.documentElement.classList.contains("dark")).toBe(false);
  expect(localStorage.getItem(THEME_KEY)).toBe("light");

  await userEvent.click(screen.getByRole<HTMLInputElement>("radio", { name: "System" }));
  expect(localStorage.getItem(THEME_KEY)).toBeNull();
});

test("signs out and closes on Escape or a click outside", async () => {
  const onSignOut = vi.fn();
  render(<UserMenu email="admin@example.test" onSignOut={onSignOut} />);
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
