// The interface in Russian (R-1, R-2): the screens follow the language, the switch re-renders them
// without a reload and keeps the screen.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import { signInError } from "@/pages/login-page";
import { FakeServer, fakeApi, IDS, json, projectAdmin, sessionBody } from "@/testing/fake-api";
import { setLanguagePreference } from "./locale";

const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "active",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};

function open(path: string, api: Api) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  act(() => setLanguagePreference("system"));
});

test("the sign-in screen follows the browser's language (R-1)", async () => {
  vi.spyOn(navigator, "languages", "get").mockReturnValue(["ru-RU", "en"]);
  act(() => setLanguagePreference("system"));
  open("/login", fakeApi(new FakeServer()));
  expect(await screen.findByRole("button", { name: "Войти" })).toBeTruthy();
  expect(screen.getByLabelText("Пароль")).toBeTruthy();
  expect(signInError(400, "")).toBe("Введите email и пароль");
  expect(signInError(403, "")).toMatch(/^Эта учётная запись не может войти в админку/);
});

test("the switch re-renders the open screen in the other language (R-2)", async () => {
  const fake = new FakeServer()
    .on("POST /api/admin/v1/auth/login", () => json(200, sessionBody(projectAdmin())))
    .on(`GET /api/admin/v1/projects/${IDS.project}`, () => json(200, PROJECT));
  const api = fakeApi(fake);
  await api.signIn(projectAdmin().email, "pw");
  const history = open("/projects", api);
  const table = await screen.findByRole("table", { name: "Projects" });
  expect(within(table).getByText("Active")).toBeTruthy();

  await userEvent.click(screen.getByRole("button", { name: /^User menu/ }));
  await userEvent.click(screen.getByRole("radio", { name: "Русский" }));

  const russian = await screen.findByRole("table", { name: "Проекты" });
  expect(within(russian).getByText("Активен")).toBeTruthy();
  expect(within(russian).getByText("Администратор проекта")).toBeTruthy();
  expect(screen.getByRole("link", { name: "Справка" })).toBeTruthy();
  expect(history.location.pathname).toBe("/projects");
});
