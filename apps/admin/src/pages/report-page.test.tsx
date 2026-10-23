// Reports of a project (task 5.7, S5-3, S5-4, S5-8): the list, the report screen with its filters
// in the URL, states, expanding a pivot, the settings «Reports» — on a fake API.
import type { components } from "@sfa/api-client";
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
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
  platformAdmin,
  projectAdmin,
  sessionBody,
  user,
} from "@/testing/fake-api";
import { openSection, projectMenu } from "@/testing/project-menu";

type ReportListEntry = components["schemas"]["ReportListEntry"];
type ReportResult = components["schemas"]["ReportResult"];
type ReportColumn = components["schemas"]["ReportColumn"];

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
const last7 = { field: "sys.date", op: "between", value: { relative: "last_7_days" } };

const PLAN: ReportListEntry = {
  id: rid(1),
  template_key: "plan_completion",
  title: "Plan completion",
  visible_to_client: true,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Plan and fact by staff and day",
      view: "pivot",
      rows: ["sys.user"],
      columns: [{ field: "sys.date", grain: "day" }],
      metrics: [{ field: "sys.planned_visits" }, { field: "sys.plan_completion" }],
      filters: last7,
    },
    {
      schema_version: 1,
      title: "Plan completion",
      view: "kpi",
      metrics: [{ field: "sys.plan_completion" }],
      filters: last7,
    },
  ],
};

const OOS: ReportListEntry = {
  id: rid(3),
  template_key: "availability",
  title: "Availability (OOS)",
  visible_to_client: true,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "OOS by SKU, chain and region",
      view: "pivot",
      rows: ["sys.product", "attr.outlet.chain", "attr.outlet.region"],
      metrics: [{ field: "q.on_shelf", agg: "share_false", label: "OOS, %" }],
      filters: { field: "sys.date", op: "between", value: { relative: "last_30_days" } },
      sort: [{ metric: 0, dir: "desc" }],
    },
    {
      schema_version: 1,
      title: "OOS by week",
      view: "chart",
      chart: "line",
      rows: [{ field: "sys.date", grain: "week" }],
      metrics: [{ field: "q.on_shelf", agg: "share_false", label: "OOS, %" }],
    },
  ],
};

const PRICES: ReportListEntry = {
  id: rid(4),
  template_key: "prices",
  title: "Prices",
  visible_to_client: true,
  missing_params: ["price"],
  views: [
    { schema_version: 1, title: "Prices", view: "pivot", rows: ["sys.product"], metrics: [] },
  ],
};

const PROMO: ReportListEntry = {
  id: rid(5),
  template_key: "promo",
  title: "Promo",
  visible_to_client: true,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Outlets with an active promo",
      view: "table",
      rows: ["sys.outlet", "attr.outlet.chain", "q.promo_period"],
      metrics: [{ field: "sys.photos" }],
      filters: { field: "q.promo_period", op: "active_on", value: { relative: "today" } },
    },
  ],
};

const PHOTOS: ReportListEntry = {
  id: rid(6),
  template_key: "photos",
  title: "Photo report",
  visible_to_client: true,
  missing_params: [],
  views: [{ schema_version: 1, title: "Photo report", view: "photos", filters: last7 }],
};

const TEAM: ReportListEntry = {
  id: rid(2),
  template_key: "team_activity",
  title: "Team activity",
  visible_to_client: false,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Team activity",
      view: "table",
      rows: ["sys.user"],
      metrics: [{ field: "sys.visits" }, { field: "sys.last_sync_at" }],
      filters: { field: "sys.date", op: "between", value: { relative: "today" } },
    },
  ],
};

/** A pivot with a date on the first level (a builder report of slice 6): date groups do not open. */
const WEEKLY: ReportListEntry = {
  id: rid(7),
  template_key: null,
  title: "Visits by week",
  visible_to_client: false,
  missing_params: [],
  views: [
    {
      schema_version: 1,
      title: "Visits by week and employee",
      view: "pivot",
      rows: [{ field: "sys.date", grain: "week" }, "sys.user"],
      metrics: [{ field: "sys.visits" }],
    },
  ],
};

const REPORTS = [PLAN, TEAM, OOS, PRICES, PROMO, PHOTOS, WEEKLY];

/** How many next runs of a deeper OOS level are refused as busy. */
let busyLevels = 0;

const col = (c: Partial<ReportColumn> & Pick<ReportColumn, "field" | "kind" | "type">) =>
  ({
    label: c.field,
    grain: null,
    agg: null,
    currency: null,
    options: null,
    ...c,
  }) as ReportColumn;

const result = (
  columns: ReportColumn[],
  rows: ReportResult["rows"],
  labels = {},
): ReportResult => ({
  columns,
  rows,
  labels,
  truncated: false,
  next_cursor: null,
});

const ANNA = "0c000000-0000-4000-8000-000000000005";
const BOB = "0c000000-0000-4000-8000-000000000006";
const SKU = "0e000000-0000-4000-8000-000000000001";
const SHOP = "0d000000-0000-4000-8000-000000000001";

const PLAN_PIVOT = result(
  [
    col({ field: "sys.user", kind: "dimension", type: "user", label: "Employee" }),
    col({ field: "sys.date", kind: "dimension", type: "date", grain: "day", label: "Date" }),
    col({ field: "sys.planned_visits", kind: "metric", type: "integer", label: "Planned" }),
    col({ field: "sys.plan_completion", kind: "metric", type: "percent", label: "Done, %" }),
  ],
  [
    [ANNA, "2026-10-20", 4, 75],
    [ANNA, "2026-10-21", 5, 100],
    [BOB, "2026-10-21", 3, null],
  ],
  { [ANNA]: "Anna Field", [BOB]: "Bob Field" },
);

const PLAN_KPI = result(
  [col({ field: "sys.plan_completion", kind: "metric", type: "percent", label: "Plan" })],
  [[87.5]],
);

const userChoices = result(
  [col({ field: "sys.user", kind: "dimension", type: "user", label: "Employee" })],
  [[ANNA], [BOB]],
  { [ANNA]: "Anna Field", [BOB]: "Bob Field" },
);
const textChoices = (field: string, values: string[]) =>
  result(
    [col({ field, kind: "dimension", type: "text" })],
    values.map((v) => [v]),
  );

const OOS_LEVEL = (level: number) =>
  level === 0
    ? result(
        [
          col({ field: "sys.product", kind: "dimension", type: "product", label: "SKU" }),
          col({ field: "q.on_shelf", kind: "metric", type: "percent", label: "OOS, %" }),
        ],
        [
          [SKU, 12.5],
          [null, 3],
        ],
        { [SKU]: "Cola 0.5" },
      )
    : result(
        [
          col({ field: "sys.product", kind: "dimension", type: "product", label: "SKU" }),
          col({ field: "attr.outlet.chain", kind: "dimension", type: "text", label: "Chain" }),
          col({ field: "q.on_shelf", kind: "metric", type: "percent", label: "OOS, %" }),
        ],
        [
          [SKU, "Lidl", 20],
          [SKU, "Aldi", 5],
        ],
        { [SKU]: "Cola 0.5" },
      );

interface RunBody {
  view?: number;
  period?: unknown;
  date?: unknown;
  filters?: unknown;
  definition?: { title: string; rows: unknown[]; view: string; filters?: unknown };
}

const runs: Record<string, (body: RunBody) => Response> = {
  [PLAN.id]: (b) => json(200, b.view === 1 ? PLAN_KPI : PLAN_PIVOT),
  [TEAM.id]: () =>
    json(
      200,
      result(
        [
          col({ field: "sys.user", kind: "dimension", type: "user", label: "Employee" }),
          col({ field: "sys.visits", kind: "metric", type: "integer", label: "Visits" }),
          col({ field: "sys.last_sync_at", kind: "metric", type: "datetime", label: "Last sync" }),
        ],
        [[ANNA, 6, "2026-10-21T15:30:00.000Z"]],
        { [ANNA]: "Anna Field" },
      ),
    ),
  [OOS.id]: () =>
    json(
      200,
      result(
        [
          col({ field: "sys.date", kind: "dimension", type: "date", grain: "week", label: "Week" }),
          col({ field: "q.on_shelf", kind: "metric", type: "percent", label: "OOS, %" }),
        ],
        [
          ["2026-10-05", 10],
          ["2026-10-12", 12],
        ],
      ),
    ),
  [PROMO.id]: () =>
    json(
      200,
      result(
        [
          col({ field: "sys.outlet", kind: "dimension", type: "outlet", label: "Outlet" }),
          col({ field: "attr.outlet.chain", kind: "dimension", type: "text", label: "Chain" }),
          col({ field: "q.promo_period", kind: "dimension", type: "daterange", label: "Promo" }),
          col({ field: "sys.photos", kind: "metric", type: "integer", label: "Photos" }),
        ],
        [
          [SHOP, "Lidl", "2026-10-01/2026-10-31", 3],
          [SHOP, "Lidl", "2026-11-01/2026-11-05", 0],
        ],
        { [SHOP]: "Shop One" },
      ),
    ),
};

/** Answers of `/report-runs`: choices of filters and levels of the OOS pivot. */
function definitionRun(body: RunBody): Response {
  const def = body.definition;
  if (def?.view === "table" && def.rows.length === 1 && !def.filters) {
    const field = def.rows[0] as string;
    if (field === "sys.user" || field === "sys.supervisor") return json(200, userChoices);
    if (field === "attr.outlet.chain") return json(200, textChoices(field, ["Lidl", "Aldi"]));
    return json(200, textChoices(field, []));
  }
  if (def?.title === "OOS by SKU, chain and region") {
    if (def.rows.length > 1 && busyLevels > 0) {
      busyLevels--;
      return json(429, {
        statusCode: 429,
        error: "Too Many Requests",
        message: "busy",
        code: "report_busy",
      });
    }
    return json(200, OOS_LEVEL(def.rows.length - 1));
  }
  if (def?.title === "Visits by week and employee")
    return json(
      200,
      result(
        [
          col({ field: "sys.date", kind: "dimension", type: "date", grain: "week", label: "Week" }),
          col({ field: "sys.visits", kind: "metric", type: "integer", label: "Visits" }),
        ],
        [["2026-10-12", 9]],
      ),
    );
  return json(400, { statusCode: 400, error: "Bad Request", message: "unexpected" });
}

function server() {
  return new FakeServer()
    .on(`GET ${P}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${P}/reports`, () => json(200, REPORTS))
    .on(`POST ${P}/report-runs`, async (r) => definitionRun((await r.json()) as RunBody));
}

function withRuns(fake: FakeServer, overrides: Record<string, (body: RunBody) => Response> = {}) {
  for (const report of REPORTS) {
    const handler = overrides[report.id] ?? runs[report.id];
    if (handler)
      fake.on(`POST ${P}/reports/${report.id}/run`, async (r) =>
        handler((await r.json()) as RunBody),
      );
  }
  return fake;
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

const member = (role: SessionUser["memberships"][number]["role"]) =>
  user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role }] });

async function bodies(fake: FakeServer, path: string): Promise<RunBody[]> {
  const out: RunBody[] = [];
  for (const r of fake.requests) {
    if (`${r.method} ${new URL(r.url).pathname}` === path)
      out.push((await r.clone().json()) as RunBody);
  }
  return out;
}

const reportPath = (report: ReportListEntry, search = "") =>
  `/projects/${IDS.project}/reports/${report.id}${search}`;

describe("navigation and the list", () => {
  test("Project admin: «Reports» in the menu of a project; the list says what is not set up", async () => {
    const history = await open(withRuns(server()), "/projects");
    await openSection("Demo Merch", "Reports");
    expect(await screen.findByRole("heading", { name: "Reports: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/reports`);
    const list = await screen.findByRole("table", { name: "Reports" });
    expect(
      within(list)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(REPORTS.map((r) => r.title));
    expect(
      within(list).getByText(/Not set up: choose the shelf price question in the project settings/),
    ).toBeTruthy();
    await userEvent.click(within(list).getByRole("link", { name: "Plan completion" }));
    expect(await screen.findByRole("heading", { name: "Plan completion" })).toBeTruthy();
  });

  test("a supervisor gets the reports", async () => {
    await open(server(), `/projects/${IDS.project}/reports`, member("supervisor"));
    expect((await projectMenu()).getByRole("link", { name: "Reports" })).toBeTruthy();
  });

  test("an observer: reports and the home page (5.11)", async () => {
    await open(server(), `/projects/${IDS.project}/reports`, member("observer"));
    const menu = await projectMenu();
    expect(menu.getByRole("link", { name: "Reports" }).getAttribute("aria-current")).toBe("page");
    expect(menu.getByRole("link", { name: "Home" })).toBeTruthy();
  });

  test("an observer of a project hiding names: no Employee or Supervisor filter (S5-9)", async () => {
    const fake = withRuns(server()).on(`GET ${P}`, () =>
      json(200, { ...PROJECT, hide_staff_names: true }),
    );
    await open(fake, reportPath(PLAN), member("observer"));
    expect(await screen.findByLabelText("Chain")).toBeTruthy();
    expect(screen.queryByLabelText("Employee")).toBeNull();
    expect(screen.queryByLabelText("Supervisor")).toBeNull();
    // No choices of a staff filter were asked either: the screen waited for the project.
    const runs = await bodies(fake, `POST ${P}/report-runs`);
    expect(runs.some((b) => JSON.stringify(b).includes("sys.user"))).toBe(false);
    // Nor a link to settings the observer cannot open.
    expect(screen.queryByRole("link", { name: /settings/i })).toBeNull();
  });

  test("Platform admin: a project of a client has «Reports» in its menu", async () => {
    await open(withRuns(server()), `/tenants/${IDS.tenant}`, platformAdmin());
    await openSection("Demo Merch", "Reports");
    expect(await screen.findByRole("heading", { name: "Reports: Demo Merch" })).toBeTruthy();
  });
});

describe("report screen", () => {
  test("Plan completion: KPI on top, the pivot by employee with a column per day (S5-3)", async () => {
    const fake = withRuns(server());
    await open(fake, reportPath(PLAN));
    expect(await screen.findByRole("status", { name: "Plan completion" })).toBeTruthy();
    expect(screen.getByRole("status", { name: "Plan completion" }).textContent).toBe("87.5%");
    const grid = await screen.findByRole("region", {
      name: "Plan and fact by staff and day: rows",
    });
    expect(await within(grid).findByText("Anna Field")).toBeTruthy();
    expect(within(grid).getByText("Bob Field")).toBeTruthy();
    expect(within(grid).getByText("20 Oct 2026")).toBeTruthy();
    expect(within(grid).getByText("21 Oct 2026")).toBeTruthy();
    expect(within(grid).getByText("75%")).toBeTruthy();
    expect(within(grid).getByText("100%")).toBeTruthy();
    // Without filters the definition's own period runs.
    const sent = await bodies(fake, `POST ${P}/reports/${PLAN.id}/run`);
    expect(sent).toContainEqual({ view: 0 });
    expect(sent).toContainEqual({ view: 1 });
    // The default period of the report is selected.
    expect((screen.getByLabelText("Period") as HTMLSelectElement).value).toBe("last_7_days");
  });

  test("filters go to the URL and to every view; reset clears them", async () => {
    const fake = withRuns(server());
    const history = await open(fake, reportPath(PLAN));
    await screen.findByRole("region", { name: "Plan and fact by staff and day: rows" });
    await userEvent.selectOptions(screen.getByLabelText("Period"), "this_month");
    await within(screen.getByLabelText("Employee")).findByRole("option", { name: "Bob Field" });
    await userEvent.selectOptions(screen.getByLabelText("Employee"), BOB);
    await userEvent.selectOptions(screen.getByLabelText("Chain"), "Lidl");
    await waitFor(() => {
      const search = new URLSearchParams(history.location.search);
      expect(search.get("period")).toBe("this_month");
      expect(search.get("user")).toBe(BOB);
      expect(search.get("chain")).toBe("Lidl");
    });
    const period = { from: { relative: "this_month" }, to: { relative: "this_month" } };
    const filters = {
      all: [
        { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
        { field: "sys.user", op: "eq", value: BOB },
      ],
    };
    await waitFor(async () => {
      const sent = await bodies(fake, `POST ${P}/reports/${PLAN.id}/run`);
      expect(sent).toContainEqual({ view: 0, period, filters });
      expect(sent).toContainEqual({ view: 1, period, filters });
    });
    // The choices of a filter come from the visits of the chosen period.
    const choices = await bodies(fake, `POST ${P}/report-runs`);
    expect(choices).toContainEqual({
      definition: {
        schema_version: 1,
        title: "Employee",
        view: "table",
        rows: ["sys.user"],
        limit: 1000,
      },
      period,
    });
    await userEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await waitFor(() => expect(history.location.search).toBe(""));
  });

  test("Excel exports the report with the screen's filters; «Exports» is in the header", async () => {
    const created = {
      id: "0e100000-0000-4000-8000-000000000001",
      kind: "excel",
      status: "queued",
      title: "Plan completion 2026-10-22",
      file_name: "Plan completion 2026-10-22.xlsx",
      done: 0,
      total: null,
      progress: null,
      size_bytes: null,
      error: null,
      created_at: "2026-10-22T08:00:00.000Z",
      finished_at: null,
      expires_at: "2026-10-29T08:00:00.000Z",
      downloaded: false,
    };
    const fake = withRuns(server())
      .on(`GET ${P}/exports`, () => json(200, []))
      .on(`POST ${P}/exports`, () => json(202, created))
      .on(`GET ${P}/exports/${created.id}`, () => json(200, created));
    await open(fake, reportPath(PLAN, "?period=this_month&chain=Lidl"));
    expect(await screen.findByRole("button", { name: "Exports" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "Excel" }));
    expect(await screen.findByRole("dialog", { name: "Preparing the file…" })).toBeTruthy();
    expect(await bodies(fake, `POST ${P}/exports`)).toEqual([
      {
        kind: "excel",
        report_id: PLAN.id,
        period: { from: { relative: "this_month" }, to: { relative: "this_month" } },
        filters: { field: "attr.outlet.chain", op: "eq", value: "Lidl" },
      },
    ]);
  });

  test("«Exports» in the header for who opens the reports: the observer too (5.11)", async () => {
    for (const role of ["supervisor", "observer"] as const) {
      await open(
        withRuns(server()).on(`GET ${P}/exports`, () => json(200, [])),
        reportPath(PLAN),
        member(role),
      );
      expect(await screen.findByRole("button", { name: "Exports" })).toBeTruthy();
      cleanup();
    }
    // A user of another project only: no reports here, no «Exports» and no request for them.
    const fake = withRuns(server()).on(`GET ${P}/exports`, () => json(200, []));
    await open(
      fake,
      reportPath(PLAN),
      user({
        memberships: [
          { tenant_id: IDS.tenant, project_id: IDS.otherProject, role: "project_admin" },
        ],
      }),
    );
    expect(await screen.findByRole("heading", { name: "Plan completion" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Exports/ })).toBeNull();
    expect(fake.calls()).not.toContain(`GET ${P}/exports`);
  });

  test("a link with filters opens the report with them; custom dates", async () => {
    const fake = withRuns(server());
    const history = await open(
      fake,
      reportPath(PLAN, `?period=custom&from=2026-10-01&to=2026-10-07&outlet=${SHOP}`),
    );
    await screen.findByRole("region", { name: "Plan and fact by staff and day: rows" });
    expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-10-01");
    expect((screen.getByLabelText("To") as HTMLInputElement).value).toBe("2026-10-07");
    // An outlet from the link stays selectable though the period has no visits to it.
    expect((screen.getByLabelText("Outlet") as HTMLSelectElement).value).toBe(SHOP);
    const sent = await bodies(fake, `POST ${P}/reports/${PLAN.id}/run`);
    expect(sent).toContainEqual({
      view: 0,
      period: { from: "2026-10-01", to: "2026-10-07" },
      filters: { field: "sys.outlet", op: "eq", value: SHOP },
    });
    await userEvent.clear(screen.getByLabelText("To"));
    await userEvent.type(screen.getByLabelText("To"), "2026-10-09");
    await waitFor(() =>
      expect(new URLSearchParams(history.location.search).get("to")).toBe("2026-10-09"),
    );
  });

  test("switching to custom dates starts with today", async () => {
    const history = await open(withRuns(server()), reportPath(PLAN));
    await screen.findByRole("region", { name: "Plan and fact by staff and day: rows" });
    await userEvent.selectOptions(screen.getByLabelText("Period"), "custom");
    // Today in the project's zone (Europe/Warsaw), not in UTC.
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(
      new Date(),
    );
    await waitFor(() => {
      const search = new URLSearchParams(history.location.search);
      expect(search.get("period")).toBe("custom");
      expect(search.get("from")).toBe(today);
      expect(search.get("to")).toBe(today);
    });
  });

  test("Team activity: no outlet filters (staff rows), times in the project's zone", async () => {
    await open(withRuns(server()), reportPath(TEAM, "?chain=Lidl"));
    const grid = await screen.findByRole("region", { name: "Team activity: rows" });
    expect(await within(grid).findByText("21 Oct, 17:30")).toBeTruthy();
    expect(screen.queryByLabelText("Chain")).toBeNull();
    expect(screen.getByLabelText("Employee")).toBeTruthy();
  });

  test("Availability: a group opens with a new query one level deeper (RFC-5)", async () => {
    const fake = withRuns(server());
    await open(fake, reportPath(OOS));
    const grid = await screen.findByRole("region", { name: "OOS by SKU, chain and region: rows" });
    expect(await within(grid).findByText("Cola 0.5")).toBeTruthy();
    expect(within(grid).getByText("12.5%")).toBeTruthy();
    // An empty group cannot be opened.
    expect(within(grid).getByText("Not set")).toBeTruthy();
    expect(within(grid).getAllByRole("button")).toHaveLength(1);
    await userEvent.click(within(grid).getByRole("button", { name: "Expand Cola 0.5" }));
    expect(await within(grid).findByText("Lidl")).toBeTruthy();
    expect(within(grid).getByText("20%")).toBeTruthy();
    const levels = (await bodies(fake, `POST ${P}/report-runs`)).filter(
      (b) => b.definition?.title === "OOS by SKU, chain and region",
    );
    expect(levels.map((b) => b.definition?.rows)).toEqual([
      ["sys.product"],
      ["sys.product", "attr.outlet.chain"],
    ]);
    expect(levels[1]?.definition?.filters).toEqual({
      all: [
        { field: "sys.date", op: "between", value: { relative: "last_30_days" } },
        { field: "sys.product", op: "eq", value: SKU },
      ],
    });
    // The chain level opens further; closing the SKU closes everything inside it.
    expect(within(grid).getByRole("button", { name: "Expand Lidl" })).toBeTruthy();
    await userEvent.click(within(grid).getByRole("button", { name: "Collapse Cola 0.5" }));
    await waitFor(() => expect(within(grid).queryByText("Lidl")).toBeNull());
    // The chart of the report runs too.
    expect(await screen.findByRole("img", { name: "OOS by week" })).toBeTruthy();
  });

  test("an opened group refused as busy says so and runs again", async () => {
    busyLevels = 1;
    await open(withRuns(server()), reportPath(OOS));
    const grid = await screen.findByRole("region", { name: "OOS by SKU, chain and region: rows" });
    await userEvent.click(await within(grid).findByRole("button", { name: "Expand Cola 0.5" }));
    expect(await within(grid).findByText(/Other reports of the project are running/)).toBeTruthy();
    await userEvent.click(within(grid).getByRole("button", { name: "Try again" }));
    expect(await within(grid).findByText("Lidl")).toBeTruthy();
  });

  test("a date group does not open (ADR-0070 п. 3)", async () => {
    await open(withRuns(server()), reportPath(WEEKLY));
    const grid = await screen.findByRole("region", { name: "Visits by week and employee: rows" });
    expect(await within(grid).findByText("Week of 12 Oct 2026")).toBeTruthy();
    expect(within(grid).queryByRole("button")).toBeNull();
  });

  test("Promo: a date instead of the period", async () => {
    const fake = withRuns(server());
    await open(fake, reportPath(PROMO));
    const grid = await screen.findByRole("region", { name: "Outlets with an active promo: rows" });
    expect(await within(grid).findByText("1 Oct 2026 – 31 Oct 2026")).toBeTruthy();
    expect(screen.queryByLabelText("Period")).toBeNull();
    await userEvent.type(screen.getByLabelText("Date"), "2026-10-20");
    await waitFor(async () => {
      const sent = await bodies(fake, `POST ${P}/reports/${PROMO.id}/run`);
      expect(sent).toContainEqual({ view: 0, date: "2026-10-20" });
    });
  });

  test("Promo: the number of photos opens the photo report of the outlet and promo period", async () => {
    const history = await open(withRuns(server()), reportPath(PROMO));
    const grid = await screen.findByRole("region", { name: "Outlets with an active promo: rows" });
    // No link for zero photos.
    expect(await within(grid).findByText("0")).toBeTruthy();
    expect(within(grid).getAllByRole("link")).toHaveLength(1);
    await userEvent.click(
      within(grid).getByRole("link", { name: "3 photos: open in the photo report" }),
    );
    await waitFor(() => expect(history.location.pathname).toBe(reportPath(PHOTOS)));
    // The photo report shows the period of the link in its fields.
    await waitFor(() =>
      expect((screen.getByLabelText("From") as HTMLInputElement).value).toBe("2026-10-01"),
    );
    expect((screen.getByLabelText("To") as HTMLInputElement).value).toBe("2026-10-31");
    expect(Object.fromEntries(new URLSearchParams(history.location.search))).toEqual({
      outlet: SHOP,
      period: "custom",
      from: "2026-10-01",
      to: "2026-10-31",
    });
  });

  test("not set up: the admin is sent to the settings, a supervisor is told who sets it", async () => {
    await open(withRuns(server()), reportPath(PRICES));
    const state = await screen.findByRole("status");
    expect(state.textContent).toContain("This report is not set up yet.");
    expect(within(state).getByRole("link", { name: "project settings" })).toBeTruthy();
    expect(screen.queryByLabelText("Period")).toBeNull();
  });

  test("not set up for a supervisor: no settings link", async () => {
    await open(withRuns(server()), reportPath(PRICES), member("supervisor"));
    const state = await screen.findByRole("status");
    expect(state.textContent).toContain("The project admin has to choose the shelf price question");
    expect(within(state).queryByRole("link")).toBeNull();
  });

  test("a run refused as not configured shows the same state", async () => {
    const fake = withRuns(server(), {
      [TEAM.id]: () =>
        json(409, {
          statusCode: 409,
          error: "Conflict",
          message: "not configured",
          code: "report_not_configured",
          missing_params: ["availability"],
        }),
    });
    await open(fake, reportPath(TEAM));
    expect((await screen.findByRole("status")).textContent).toContain("availability question");
  });

  test("too heavy and busy; busy can be retried", async () => {
    let busy = true;
    const fake = withRuns(server(), {
      [PLAN.id]: (b) =>
        b.view === 1
          ? json(422, {
              statusCode: 422,
              error: "Unprocessable Entity",
              message: "heavy",
              code: "report_too_heavy",
            })
          : busy
            ? json(429, {
                statusCode: 429,
                error: "Too Many Requests",
                message: "busy",
                code: "report_busy",
              })
            : json(200, PLAN_PIVOT),
    });
    await open(fake, reportPath(PLAN));
    expect(
      await screen.findByText("The report is too heavy: narrow the period or remove a dimension."),
    ).toBeTruthy();
    expect(await screen.findByText(/Other reports of the project are running/)).toBeTruthy();
    busy = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(
      await screen.findByRole("region", { name: "Plan and fact by staff and day: rows" }),
    ).toBeTruthy();
  });

  test("other errors and an unknown report", async () => {
    const fake = withRuns(server(), {
      [TEAM.id]: () => json(400, { statusCode: 400, error: "Bad Request", message: "bad field" }),
    });
    await open(fake, reportPath(TEAM));
    expect(await screen.findByText("Could not run the report: bad field")).toBeTruthy();
  });

  test("a report not in the project", async () => {
    await open(withRuns(server()), `/projects/${IDS.project}/reports/${rid(9)}`);
    expect(await screen.findByText("This report is not in the project.")).toBeTruthy();
  });
});
