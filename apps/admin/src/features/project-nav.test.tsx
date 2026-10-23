// The side menu of a project (issue 322) in the app: the open section, the switch to another
// project, no menu outside a project and in the wide builder; on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { projectMenu } from "@/testing/project-menu";
import { MENU_HIDDEN_KEY } from "./project-nav";

const API = "/api/admin/v1";
const project = (id: string, name: string) => ({
  id,
  tenant_id: IDS.tenant,
  name,
  status: "active",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  hide_staff_names: false,
  created_at: "2026-10-15T08:00:00.000Z",
});
const DEMO = project(IDS.project, "Demo Merch");
const OTHER = project(IDS.otherProject, "Other Merch");

function server() {
  return new FakeServer()
    .on(`GET ${API}/projects/${DEMO.id}`, () => json(200, DEMO))
    .on(`GET ${API}/projects/${OTHER.id}`, () => json(200, OTHER))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [DEMO, OTHER]))
    .on(`GET ${API}/tenants`, () => json(200, []));
}

async function open(path: string, who: SessionUser) {
  return (await openWith(path, who)).history;
}

async function openWith(path: string, who: SessionUser) {
  const fake = server();
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { unmount } = render(<App api={api} queryClient={queryClient} history={history} />);
  return { history, unmount };
}

const admin = (...projects: string[]) =>
  user({
    memberships: projects.map((p) => ({
      tenant_id: IDS.tenant,
      project_id: p,
      role: "project_admin" as const,
    })),
  });

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("the project menu", () => {
  test("the open section is marked, a click opens another one", async () => {
    const history = await open(`/projects/${DEMO.id}/rejections`, admin(DEMO.id));
    const menu = await projectMenu();
    expect(menu.getByRole("link", { name: "Rejected uploads" }).getAttribute("aria-current")).toBe(
      "page",
    );
    expect(menu.getByRole("link", { name: "Visits" }).getAttribute("aria-current")).toBeNull();
    // Every section has its icon; the open one takes the accent (ADR-0099).
    for (const link of menu.getAllByRole("link")) expect(link.querySelector("svg")).not.toBeNull();
    expect(
      menu
        .getByRole("link", { name: "Rejected uploads" })
        .querySelector("svg")
        ?.getAttribute("class"),
    ).toContain("text-link");
    // One project: its name, no switch.
    expect(await menu.findByText("Demo Merch")).toBeTruthy();
    expect(menu.queryByRole("combobox", { name: "Project" })).toBeNull();

    await userEvent.click(menu.getByRole("link", { name: "Tasks" }));
    expect(history.location.pathname).toBe(`/projects/${DEMO.id}/tasks`);
  });

  test("several projects: the switch opens the home page of another one", async () => {
    const history = await open(`/projects/${DEMO.id}/rejections`, admin(DEMO.id, OTHER.id));
    const menu = await projectMenu();
    const switcher = await menu.findByRole("combobox", { name: "Project" });
    await waitFor(() => expect(menu.getAllByRole("option")).toHaveLength(2));
    expect((switcher as HTMLSelectElement).value).toBe(DEMO.id);
    await userEvent.selectOptions(switcher, "Other Merch");
    expect(history.location.pathname).toBe(`/projects/${OTHER.id}`);
  });

  test("Platform admin switches among the projects of the client", async () => {
    await open(`/projects/${DEMO.id}/rejections`, platformAdmin());
    const menu = await projectMenu();
    const switcher = await menu.findByRole("combobox", { name: "Project" });
    await waitFor(() =>
      expect(menu.getAllByRole("option").map((o) => o.textContent)).toEqual([
        "Demo Merch",
        "Other Merch",
      ]),
    );
    expect(switcher).toBeTruthy();
  });

  test("no menu outside a project", async () => {
    await open("/projects", admin(DEMO.id));
    expect(await screen.findByRole("link", { name: "Demo Merch" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Project" })).toBeNull();
  });

  test("«Hide menu» hides it until «Show menu», and the browser remembers it", async () => {
    const path = `/projects/${DEMO.id}/rejections`;
    const { unmount } = await openWith(path, admin(DEMO.id));
    await projectMenu();
    await userEvent.click(screen.getByRole("button", { name: "Hide menu" }));
    expect(screen.queryByRole("navigation", { name: "Project" })).toBeNull();
    expect(localStorage.getItem(MENU_HIDDEN_KEY)).toBe("1");

    // Another visit of the admin in this browser: still hidden.
    unmount();
    await openWith(path, admin(DEMO.id));
    const show = await screen.findByRole("button", { name: "Show menu" });
    expect(screen.queryByRole("navigation", { name: "Project" })).toBeNull();
    await userEvent.click(show);
    expect(await projectMenu()).toBeTruthy();
    expect(localStorage.getItem(MENU_HIDDEN_KEY)).toBeNull();
  });

  test("without storage the menu shows and still hides for the page", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    await open(`/projects/${DEMO.id}/rejections`, admin(DEMO.id));
    await projectMenu();
    await userEvent.click(screen.getByRole("button", { name: "Hide menu" }));
    expect(await screen.findByRole("button", { name: "Show menu" })).toBeTruthy();
  });
});
