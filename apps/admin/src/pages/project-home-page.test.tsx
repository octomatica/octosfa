// The home page of a project (task 5.10, S5-7): the project name leads to it, tiles open their
// reports with the period of the month, rows of «Needs attention» open the filtered report or the
// task, «Show all», sections of the role — on a fake API.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
  user,
} from "@/testing/fake-api";

type ProjectHome = components["schemas"]["ProjectHome"];

const API = "/api/admin/v1";
const P = `${API}/projects/${IDS.project}`;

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

const rid = (n: number) => `0b000000-0000-4000-8000-00000000000${n}`;
const uid = (n: number) => `0c000000-0000-4000-8000-0000000000${String(n).padStart(2, "0")}`;

const tasks = Array.from({ length: 11 }, (_, i) => ({
  kind: "task_overdue" as const,
  task_id: uid(i + 20),
  assignee_id: uid(5),
  assignee_name: "Anna Field",
  outlet_id: uid(9),
  outlet_name: `Shop ${i + 1}`,
  due_date: "2026-10-10",
}));

const HOME: ProjectHome = {
  today: "2026-10-15",
  period: { from: "2026-10-01", to: "2026-10-15" },
  previous_period: { from: "2026-09-01", to: "2026-09-15" },
  tiles: [
    { key: "plan_completion", report_id: rid(1), value: 80, previous: 75, state: "ok" },
    { key: "oos", report_id: rid(3), value: null, previous: null, state: "not_configured" },
    { key: "visits", report_id: rid(2), value: 120, previous: 100, state: "ok" },
    { key: "photos", report_id: rid(6), value: 300, previous: 0, state: "ok" },
  ],
  visits_by_day: {
    report_id: rid(2),
    period: { from: "2026-09-16", to: "2026-10-15" },
    points: [
      { date: "2026-10-14", value: 5 },
      { date: "2026-10-15", value: 7 },
    ],
    state: "ok",
  },
  oos_by_week: {
    report_id: rid(3),
    period: { from: "2026-09-16", to: "2026-10-15" },
    points: [],
    state: "not_configured",
  },
  attention: {
    items: [
      { kind: "no_sync", user_id: uid(5), name: "Anna Field", last_sync_at: null },
      ...tasks,
      { kind: "oos_growth", product_id: uid(30), name: "Cola", share: 60, previous: 10 },
    ],
    oos_state: "ok",
    oos_report_id: rid(3),
    oos_period: { from: "2026-10-09", to: "2026-10-15" },
    activity_report_id: rid(2),
  },
};

function server(home: (r: Request) => Response = () => json(200, HOME)) {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${P}/home`, home)
    .on(`GET ${P}/reports`, () => json(200, []));
}

async function open(fake: FakeServer, path: string, who: SessionUser = projectAdmin()) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const HOME_PATH = `/projects/${IDS.project}`;

describe("project home page", () => {
  test("the project name in «Projects» opens the home page", async () => {
    const history = await open(server(), "/projects");
    await userEvent.click(await screen.findByRole("link", { name: "Home of Demo Merch" }));
    expect(await screen.findByRole("heading", { name: "Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(HOME_PATH);
  });

  test("tiles: value and change; a click opens the report for this month", async () => {
    const history = await open(server(), HOME_PATH);
    const tiles = await screen.findByRole("region", { name: "This month" });
    expect(within(tiles).getByText("1 Oct 2026 – 15 Oct 2026", { exact: false })).toBeTruthy();
    const plan = within(tiles).getByRole("link", { name: "Plan completion: 80%, +5 pp" });
    within(tiles).getByRole("link", { name: "Visits: 120, +20%" });
    // A counter that was 0 has nothing to compare with.
    expect(within(tiles).getByRole("link", { name: "Photos: 300" }).textContent).toContain(
      "No comparison",
    );
    await userEvent.click(plan);
    expect(history.location.pathname).toBe(`${HOME_PATH}/reports/${rid(1)}`);
    expect(history.location.search).toBe("?period=this_month");
  });

  test("a tile without its question leads the Project admin to the settings", async () => {
    const history = await open(server(), HOME_PATH);
    const oos = await screen.findByRole("link", { name: "OOS: set up" });
    expect(oos.textContent).toContain("Choose the question in the settings");
    expect(screen.getByText("The availability question is not chosen.")).toBeTruthy();
    await userEvent.click(oos);
    expect(history.location.pathname).toBe(`${HOME_PATH}/settings`);
  });

  test("the visits chart is drawn and its title opens its report", async () => {
    const history = await open(server(), HOME_PATH);
    expect(await screen.findByRole("img", { name: "Visits by day" })).toBeTruthy();
    await userEvent.click(screen.getByRole("link", { name: "Visits by day" }));
    expect(history.location.pathname).toBe(`${HOME_PATH}/reports/${rid(2)}`);
    expect(history.location.search).toBe("?period=custom&from=2026-09-16&to=2026-10-15");
  });

  test("needs attention: 10 rows, «Show all», each opens its report or task", async () => {
    const history = await open(server(), HOME_PATH);
    const attention = await screen.findByRole("region", { name: "Needs attention" });
    expect(within(attention).getAllByRole("listitem")).toHaveLength(10);
    await userEvent.click(within(attention).getByRole("button", { name: "Show all (13)" }));
    expect(within(attention).getAllByRole("listitem")).toHaveLength(13);
    expect(
      within(attention).getByText("0% → 60% in the last 7 days", { exact: false }),
    ).toBeTruthy();
    await userEvent.click(within(attention).getByRole("link", { name: /OOS up: Cola/ }));
    expect(history.location.pathname).toBe(`${HOME_PATH}/reports/${rid(3)}`);
    expect(history.location.search).toBe(
      `?period=custom&from=2026-10-09&to=2026-10-15&product=${uid(30)}`,
    );
  });

  test("a row without a sync opens team activity for the user today", async () => {
    const history = await open(server(), HOME_PATH);
    const attention = await screen.findByRole("region", { name: "Needs attention" });
    await userEvent.click(within(attention).getByRole("link", { name: /Never synced/ }));
    expect(history.location.pathname).toBe(`${HOME_PATH}/reports/${rid(2)}`);
    expect(history.location.search).toBe(`?period=today&user=${uid(5)}`);
  });

  test("an overdue task opens its card", async () => {
    const history = await open(server(), HOME_PATH);
    const attention = await screen.findByRole("region", { name: "Needs attention" });
    await userEvent.click(within(attention).getByRole("link", { name: /Shop 1$/ }));
    expect(history.location.pathname).toBe(`${HOME_PATH}/tasks/${uid(20)}`);
  });

  test("sections of a supervisor; a tile without its question says it is not set up", async () => {
    const supervisor = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }],
    });
    await open(server(), HOME_PATH, supervisor);
    const sections = await screen.findByRole("navigation", { name: "Sections" });
    expect(
      within(sections)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual([
      "VisitsVisits with answers and photos",
      "ReportsStandard reports of the project",
      "TasksTasks for outlets and their results",
    ]);
    expect(screen.queryByRole("link", { name: "OOS: set up" })).toBeNull();
    expect(screen.getByText("Not set up yet")).toBeTruthy();
  });

  test("nothing to attend to; a refused tile; the API refusing the page", async () => {
    const quiet: ProjectHome = {
      ...HOME,
      tiles: HOME.tiles.map((t) =>
        t.key === "visits" ? { ...t, value: null, previous: null, state: "unavailable" } : t,
      ),
      visits_by_day: { ...HOME.visits_by_day, points: [] },
      attention: { ...HOME.attention, items: [], oos_state: "unavailable" },
    };
    await open(
      server(() => json(200, quiet)),
      HOME_PATH,
    );
    expect(await screen.findByText("Nothing for now.")).toBeTruthy();
    expect(screen.getByText("OOS changes are not available now.")).toBeTruthy();
    expect(screen.getByText("Not available now, try again later")).toBeTruthy();
    expect(screen.getByText("No data for the period.")).toBeTruthy();
  });

  test("an error of the API is shown", async () => {
    await open(
      server(() => refused(403, "Reports are not available to this role")),
      HOME_PATH,
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Reports are not available to this role",
    );
  });
});
