// «Day map» (task L.6, ADR-0124 п. 12, scenarios G-1, G-5, G-6) on a fake API: the menu item while
// the location log is on, points of a person on a day of the project in a list and on the map,
// the outlet and the link of a visit, the day switch, the log off and a person out of the team.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import { todayIn } from "@/lib/day-map";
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
import { openSection, projectMenu } from "@/testing/project-menu";

const API = "/api/admin/v1";
const PROJECT = {
  id: IDS.project,
  tenant_id: IDS.tenant,
  name: "Demo Merch",
  status: "active",
  timezone: "Europe/Warsaw",
  language: "en",
  photo_retention_months: 12,
  hide_staff_names: false,
  location_log_enabled: true,
  created_at: "2026-10-15T08:00:00.000Z",
};
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const BOB = { id: "0c000000-0000-4000-8000-000000000006", name: "Bob Field" };
const VISIT = "0e000000-0000-4000-8000-000000000001";
const POINTS = `${API}/projects/${IDS.project}/location-points`;
const DAY = "2026-10-24";

const point = (n: number, source: string, at: string, accuracy: number, visit: string | null) => ({
  id: `0f000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  source,
  lat: 54.37 + n / 1000,
  lon: 18.6 + n / 1000,
  accuracy_m: accuracy,
  measured_at: at,
  visit_id: visit,
});

const POINTS_OF_ANNA = [
  point(1, "day_map", "2026-10-24T06:12:00.000Z", 35, null),
  point(2, "visit_start", "2026-10-24T07:03:00.000Z", 8, VISIT),
  point(3, "photo", "2026-10-24T07:10:00.000Z", 6, VISIT),
  point(4, "visit_finish", "2026-10-24T07:24:00.000Z", 9, VISIT),
  point(5, "day_map", "2026-10-24T13:31:00.000Z", 180, null),
];

function server(project = PROJECT) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, project))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [project]))
    .on(`GET ${API}/projects/${IDS.project}/visit-authors`, () => json(200, [ANNA, BOB]))
    .on(`GET ${API}/projects/${IDS.project}/location-settings`, () =>
      json(200, { enabled: true, retention_days: 90 }),
    )
    .on(`GET ${API}/projects/${IDS.project}/visits`, () =>
      json(200, {
        visits: [
          {
            id: VISIT,
            outlet: { name: "Żabka", address: "ul. Grunwaldzka 12" },
          },
        ],
        next_cursor: null,
      }),
    )
    .on(`GET ${POINTS}`, (request) => {
      const q = new URL(request.url).searchParams;
      const person = q.get("user_id");
      if (person === BOB.id) return refused(404, "No such member");
      return json(200, {
        user_id: person,
        date: q.get("date"),
        timezone: "Europe/Warsaw",
        points: q.get("date") === DAY ? POINTS_OF_ANNA : [],
        truncated: false,
      });
    });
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

const supervisor = () =>
  user({
    email: "sv@example.test",
    memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }],
  });

const asked = (fake: FakeServer) =>
  fake.requests
    .filter((r) => new URL(r.url).pathname === POINTS)
    .map((r) => Object.fromEntries(new URL(r.url).searchParams));

const page = `/projects/${IDS.project}/day-map`;

describe("day map", () => {
  test("«Day map» in the menu opens on today of the project and asks for a person", async () => {
    const fake = server();
    const history = await open(fake, "/projects");
    await openSection("Demo Merch", "Day map");
    await waitFor(() => expect(history.location.pathname).toBe(page));
    expect(await screen.findByRole("heading", { name: "Day map: Demo Merch" })).toBeTruthy();
    expect(screen.getByText("Choose a staff member to see their points.")).toBeTruthy();
    expect((screen.getByLabelText("Day") as HTMLInputElement).value).toBe(todayIn("Europe/Warsaw"));
    expect(asked(fake)).toEqual([]);
    const legend = screen.getByRole("list", { name: "Marks" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Visit start", "Visit finish", "Photo", "Map in the app"]);
  });

  test("the menu item is hidden while the log is off (В6)", async () => {
    await open(server({ ...PROJECT, location_log_enabled: false }), `/projects/${IDS.project}`);
    const menu = await projectMenu();
    await menu.findByRole("link", { name: "Visits" });
    expect(menu.queryByRole("link", { name: "Day map" })).toBeNull();
  });

  test("points of a person on a day: by time, with the outlet, accuracy and the visit (G-1)", async () => {
    const fake = server();
    const history = await open(fake, `${page}?date=${DAY}`);
    await screen.findByRole("option", { name: ANNA.name });
    await userEvent.selectOptions(screen.getByLabelText("Staff member"), ANNA.id);
    await waitFor(() => expect(history.location.search).toContain(`user=${ANNA.id}`));
    const list = await screen.findByRole("region", { name: "Points of the day" });
    expect(await within(list).findByText("5 points · 08:12–15:31")).toBeTruthy();
    expect(asked(fake)).toEqual([{ user_id: ANNA.id, date: DAY }]);
    const rows = within(list).getAllByRole("button");
    expect(rows.map((r) => r.textContent)).toEqual([
      "108:12 · Map in the app±35 m",
      "209:03 · Visit startŻabka · ul. Grunwaldzka 12±8 m",
      "309:10 · PhotoŻabka · ul. Grunwaldzka 12±6 m",
      "409:24 · Visit finishŻabka · ul. Grunwaldzka 12±9 m",
      "515:31 · Map in the app±180 m · low accuracy",
    ]);
    const visits = within(list).getAllByRole("link", { name: "Open visit" });
    expect(visits).toHaveLength(3);
    expect(visits[0]?.getAttribute("href")).toBe(`/projects/${IDS.project}/visits/${VISIT}`);
    expect(within(list).getByText(/Points are kept 90 days/)).toBeTruthy();
    // The map has a mark per point and nothing between them.
    const map = screen.getByRole("region", { name: "Map of the points" });
    expect(within(map).getAllByRole("button", { name: /^\d\. / })).toHaveLength(5);
    expect(map.querySelectorAll("polyline, path")).toHaveLength(0);
  });

  test("a row picks its mark, a mark picks its row", async () => {
    await open(server(), `${page}?user=${ANNA.id}&date=${DAY}`);
    const list = await screen.findByRole("region", { name: "Points of the day" });
    const rows = await within(list).findAllByRole("button");
    await userEvent.click(rows[1] as HTMLElement);
    expect(rows[1]?.getAttribute("aria-pressed")).toBe("true");
    const map = screen.getByRole("region", { name: "Map of the points" });
    const mark = within(map).getByRole("button", { name: "2. 09:03, Visit start" });
    expect(mark.querySelector("span")?.className).toMatch(/outline-foreground/);
    await userEvent.click(within(map).getByRole("button", { name: "4. 09:24, Visit finish" }));
    expect(rows[3]?.getAttribute("aria-pressed")).toBe("true");
    expect(rows[1]?.getAttribute("aria-pressed")).toBe("false");
  });

  test("previous and next day ask for those days; an empty day says so", async () => {
    const fake = server();
    const history = await open(fake, `${page}?user=${ANNA.id}&date=${DAY}`);
    await screen.findByText("5 points · 08:12–15:31");
    await userEvent.click(screen.getByRole("button", { name: "Previous day" }));
    expect(
      await screen.findByText("No points on this day. The phone sends them with its next sync."),
    ).toBeTruthy();
    expect(history.location.search).toBe(`?user=${ANNA.id}&date=2026-10-23`);
    await userEvent.click(screen.getByRole("button", { name: "Next day" }));
    await userEvent.click(screen.getByRole("button", { name: "Next day" }));
    await waitFor(() => expect(asked(fake).at(-1)?.date).toBe("2026-10-25"));
    expect(asked(fake).map((q) => q.date)).toContain("2026-10-23");
    expect(screen.getByText("Sun, 25 Oct 2026")).toBeTruthy();
  });

  test("the log off: the screen says so, the Project admin gets the settings link (G-5)", async () => {
    const fake = server().on(`GET ${POINTS}`, () =>
      json(403, {
        statusCode: 403,
        error: "Forbidden",
        message: "The location log is off",
        code: "location_log_disabled",
      }),
    );
    await open(fake, `${page}?user=${ANNA.id}&date=${DAY}`);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/The location log is off in this project/);
    expect(
      within(alert).getByRole("link", { name: "Location log settings" }).getAttribute("href"),
    ).toBe(`/projects/${IDS.project}/settings#location-log`);
  });

  test("a supervisor: no settings, a person out of the team is refused (G-6)", async () => {
    const fake = server();
    await open(fake, `${page}?user=${BOB.id}&date=${DAY}`, supervisor());
    expect((await screen.findByRole("alert")).textContent).toMatch(/No such member/);
    expect(fake.calls()).not.toContain(`GET ${API}/projects/${IDS.project}/location-settings`);
    const menu = await projectMenu();
    expect(await menu.findByRole("link", { name: "Day map" })).toBeTruthy();
  });

  test("a day cut at the API's limit says so", async () => {
    const fake = server().on(`GET ${POINTS}`, () =>
      json(200, {
        user_id: ANNA.id,
        date: DAY,
        timezone: "Europe/Warsaw",
        points: POINTS_OF_ANNA.slice(0, 2),
        truncated: true,
      }),
    );
    await open(fake, `${page}?user=${ANNA.id}&date=${DAY}`);
    expect(await screen.findByText("Only the first 2 points of the day are shown.")).toBeTruthy();
  });
});
