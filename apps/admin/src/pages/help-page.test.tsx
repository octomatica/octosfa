// Help and FAQ (task 7.11, S7-9): «Help» in the header, «?» with the article of the screen, the
// help page with its tree, search and FAQ, on a fake API and the articles of docs/help.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test } from "vitest";
import { App } from "@/app";
import { setLanguagePreference } from "@/i18n/locale";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";

const API = "/api/admin/v1";
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "draft",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  created_at: "2026-10-15T08:00:00.000Z",
};
const TENANT = { id: IDS.tenant, name: "Demo", status: "active", created_at: PROJECT.created_at };

const observer = () =>
  user({
    email: "client@example.test",
    memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
  });

async function open(path: string, who: SessionUser) {
  const fake = new FakeServer()
    .on(`GET ${API}/tenants`, () => json(200, [TENANT]))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/projects/${IDS.project}/outlets`, () => json(200, { total: 0, outlets: [] }))
    .on(`GET ${API}/projects/${IDS.project}/field-workers`, () => json(200, []));
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

describe("«?» of the header", () => {
  test("opens the article of the screen in a side panel; the screen stays", async () => {
    const history = await open("/tenants", platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Help for this screen" }));
    const panel = screen.getByRole("complementary", { name: "Help for this screen" });
    expect(
      await within(panel).findByRole("heading", { name: "Clients and projects" }),
    ).toBeTruthy();
    expect(history.location.pathname).toBe("/tenants");
    expect(screen.getByRole("heading", { name: "Clients", level: 1 })).toBeTruthy();

    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("complementary", { name: "Help for this screen" })).toBeNull();
  });

  test("going to another screen closes the panel", async () => {
    const history = await open("/tenants", platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Help for this screen" }));
    await userEvent.click(await screen.findByRole("link", { name: "Demo" }));
    await waitFor(() => expect(history.location.pathname).toBe(`/tenants/${IDS.tenant}`));
    expect(screen.queryByRole("complementary", { name: "Help for this screen" })).toBeNull();
  });

  test("Escape closes the panel", async () => {
    await open(`/projects/${IDS.project}/outlets`, projectAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Help for this screen" }));
    expect(screen.getByRole("complementary", { name: "Help for this screen" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("complementary", { name: "Help for this screen" })).toBeNull();
  });

  test("«Open in Help» opens the same article on the help page", async () => {
    const history = await open(`/projects/${IDS.project}/outlets`, projectAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Help for this screen" }));
    await userEvent.click(screen.getByRole("link", { name: "Open in Help" }));
    await waitFor(() => expect(history.location.pathname).toBe("/help"));
    expect(history.location.search).toContain("article=project-admin%2Foutlets");
    expect(await screen.findByRole("article", { name: "Outlets" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Help for this screen" })).toBeNull();
  });

  test("a screen without an article for the user: no «?»", async () => {
    // Every screen has articles (help-coverage.test.ts); the help page itself has none.
    await open("/help", projectAdmin());
    expect(await screen.findByRole("navigation", { name: "Help sections" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Help for this screen" })).toBeNull();
  });
});

describe("help page", () => {
  test("«Help» of the header opens it: the tree of the user's sections and the FAQ", async () => {
    const history = await open("/projects", projectAdmin());
    await userEvent.click(await screen.findByRole("link", { name: "Help" }));
    await waitFor(() => expect(history.location.pathname).toBe("/help"));
    const tree = screen.getByRole("navigation", { name: "Help sections" });
    expect(within(tree).getByRole("heading", { name: "Project admin" })).toBeTruthy();
    expect(within(tree).getByRole("link", { name: "Outlets" })).toBeTruthy();
    expect(within(tree).queryByRole("heading", { name: "Platform admin" })).toBeNull();

    await userEvent.click(within(tree).getByRole("link", { name: "FAQ" }));
    expect(await screen.findByRole("article", { name: "Frequently asked questions" })).toBeTruthy();
    expect(within(tree).getByRole("link", { name: "FAQ" }).getAttribute("aria-current")).toBe(
      "page",
    );
  });

  test("an observer does not see the articles of a Project admin (S7-9)", async () => {
    await open("/help", observer());
    const tree = await screen.findByRole("navigation", { name: "Help sections" });
    expect(within(tree).queryByRole("heading", { name: "Project admin" })).toBeNull();
    expect(within(tree).queryByRole("link", { name: "Outlets" })).toBeNull();
    expect(within(tree).getByRole("link", { name: "FAQ" })).toBeTruthy();
    // The article about the assistant is for every role, an item before the FAQ.
    await userEvent.click(within(tree).getByRole("link", { name: "AI assistant" }));
    expect(await screen.findByRole("article", { name: "AI assistant" })).toBeTruthy();
  });

  test("an article of another role by its link: the first article the user may read", async () => {
    await open("/help?article=project-admin%2Foutlets", observer());
    expect(await screen.findByRole("article", { name: "Your project at a glance" })).toBeTruthy();
    expect(screen.queryByRole("article", { name: "Outlets" })).toBeNull();
  });

  test("the search finds an article by a word of its text and opens it", async () => {
    await open("/help", platformAdmin());
    const search = await screen.findByRole("searchbox", { name: "Search help" });
    await userEvent.type(search, "unassign");
    const results = screen.getByRole("region", { name: "Search results" });
    await userEvent.click(within(results).getByRole("button", { name: "Outlets" }));
    expect(await screen.findByRole("article", { name: "Outlets" })).toBeTruthy();
    expect((search as HTMLInputElement).value).toBe("");

    await userEvent.type(search, "zzzz");
    expect(screen.getByText("Nothing found.")).toBeTruthy();
  });

  test("a link between articles opens the other article", async () => {
    await open("/help?article=platform-admin%2Fclients-and-projects", platformAdmin());
    const article = await screen.findByRole("article", { name: "Clients and projects" });
    await userEvent.click(within(article).getByRole("link", { name: "Outlets" }));
    expect(await screen.findByRole("article", { name: "Outlets" })).toBeTruthy();
  });
});

describe("R-7: help in Russian", () => {
  afterEach(() => setLanguagePreference("system"));

  test("«?» opens the Russian article of the screen", async () => {
    setLanguagePreference("ru");
    await open(`/projects/${IDS.project}/outlets`, projectAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Справка по этому экрану" }));
    const panel = screen.getByRole("complementary", { name: "Справка по этому экрану" });
    expect(await within(panel).findByRole("heading", { name: "Точки" })).toBeTruthy();
    expect(within(panel).getByText(/Назначить сотрудника/)).toBeTruthy();
  });

  test("the tree, the article and the search are Russian", async () => {
    setLanguagePreference("ru");
    await open("/help?article=project-admin%2Foutlets", projectAdmin());
    expect(await screen.findByRole("article", { name: "Точки" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Списки товаров и матрица ассортимента" }),
    ).toBeTruthy();

    // A Russian word finds the Russian article; the English one is not searched.
    await userEvent.type(screen.getByRole("searchbox"), "снять");
    expect(screen.getByRole("button", { name: "Точки" })).toBeTruthy();
    await userEvent.clear(screen.getByRole("searchbox"));
    await userEvent.type(screen.getByRole("searchbox"), "unassign");
    expect(screen.queryByRole("button", { name: "Точки" })).toBeNull();
  });

  test("switching back to English shows the English article", async () => {
    setLanguagePreference("ru");
    await open("/help?article=project-admin%2Foutlets", projectAdmin());
    expect(await screen.findByRole("article", { name: "Точки" })).toBeTruthy();
    act(() => setLanguagePreference("en"));
    expect(await screen.findByRole("article", { name: "Outlets" })).toBeTruthy();
  });
});
