// Visit plan screen (task 3.2, ADR-0039): the plan of a day, rules with filters, the rule form with
// errors at their fields, deactivation, the rules file — on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import { PAGE_SIZE } from "@/features/list-controls";
import type { Api } from "@/lib/api";
import { localDate } from "@/lib/plan";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";
import { openSection, projectMenu } from "@/testing/project-menu";

const API = "/api/admin/v1";
const BASE = `${API}/projects/${IDS.project}`;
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
const ANNA = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };
const BORIS = { id: "0c000000-0000-4000-8000-000000000006", name: "Boris Field" };

const outlet = (code: string) => ({
  id: `0e000000-0000-4000-8000-${code.replace(/\D/g, "").padStart(12, "0")}`,
  external_code: code,
  name: `Shop ${code}`,
  address: "Main st 1",
  city: "Warsaw",
  region: null,
  chain: null,
  channel: null,
  latitude: null,
  longitude: null,
  geofence_radius_m: null,
  timezone: "Europe/Warsaw",
  attributes: {},
  active: true,
  assignees: [],
});
const SHOP1 = outlet("SHOP-1");
const SHOP2 = outlet("SHOP-2");
const brief = (o: ReturnType<typeof outlet>) => ({
  id: o.id,
  external_code: o.external_code,
  name: o.name,
});

const rule = (n: number, overrides: object = {}) => ({
  id: `0f000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  user: ANNA,
  outlet: brief(SHOP1),
  weekdays: [1, 4],
  cycle_weeks: 1,
  valid_from: "2026-10-20",
  valid_to: null,
  template_key: null,
  template_missing: false,
  position: 1,
  active: true,
  created_at: "2026-10-20T08:00:00.000Z",
  ...overrides,
});

const RULES = [
  rule(1),
  rule(2, {
    user: BORIS,
    outlet: brief(SHOP2),
    weekdays: [5],
    cycle_weeks: 2,
    valid_to: "2026-12-31",
    template_key: "audit",
    template_missing: true,
    position: null,
  }),
  rule(3, { weekdays: null, valid_from: "2026-10-21", valid_to: "2026-10-21", active: false }),
];

const DOCUMENT = {
  schema_version: 1,
  currency: "EUR",
  templates: [
    { key: "merch", title: "Merchandising", blocks: [] },
    { key: "promo", blocks: [] },
    { title: "No key" },
  ],
};

const day = (date: string, preview = false) => ({
  date,
  preview,
  visits: [
    {
      id: "0d000000-0000-4000-8000-000000000001",
      rule_id: RULES[0]?.id,
      user: ANNA,
      outlet: { ...brief(SHOP1), address: "Main st 1", city: "Warsaw" },
      template_key: "merch",
      template_missing: false,
      position: 1,
    },
    {
      id: null,
      rule_id: RULES[1]?.id,
      user: BORIS,
      outlet: { ...brief(SHOP2), address: null, city: "Gdańsk" },
      template_key: "audit",
      template_missing: true,
      position: null,
    },
  ],
});

function server(rules = RULES) {
  return new FakeServer()
    .on(`GET ${BASE}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${BASE}/field-workers`, () => json(200, [ANNA, BORIS]))
    .on(`GET ${BASE}/config-versions`, () =>
      json(200, {
        current_version: 2,
        versions: [{ version: 2, published_at: PROJECT.created_at, published_by: IDS.user }],
      }),
    )
    .on(`GET ${BASE}/config-versions/2`, () =>
      json(200, {
        version: 2,
        published_at: PROJECT.created_at,
        published_by: IDS.user,
        document: DOCUMENT,
      }),
    )
    .on(`GET ${BASE}/outlets`, (r) => {
      const search = new URL(r.url).searchParams.get("search") ?? "";
      const found = [SHOP1, SHOP2].filter((o) => o.external_code.includes(search));
      return json(200, { total: found.length, outlets: found });
    })
    .on(`GET ${BASE}/plan-rules`, (r) => {
      const active = new URL(r.url).searchParams.get("active");
      const shown = active === "true" ? rules.filter((x) => x.active) : rules;
      return json(200, { total: shown.length, rules: shown });
    })
    .on(`GET ${BASE}/plan`, (r) => {
      const date = new URL(r.url).searchParams.get("date") ?? "";
      // A preview beyond today + 7 (ADR-0039); relative to the clock, so the test does not age.
      return json(200, day(date, date > inDays(7)));
    });
}

/** The project's date [days] after today. */
function inDays(days: number): string {
  return localDate(new Date(Date.now() + days * 86_400_000), PROJECT.timezone);
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/plan`,
  who = projectAdmin(),
) {
  const body = sessionBody(who);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const urls = (fake: FakeServer, route: string) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === route)
    .map((r) => new URL(r.url));

const region = (name: string) => screen.getByRole("region", { name });

describe("navigation", () => {
  test("Project admin: «Visit plan» in the menu of a project", async () => {
    const history = await open(server(), "/projects");
    await openSection("Demo Merch", "Visit plan");
    expect(await screen.findByRole("heading", { name: "Visit plan: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/plan`);
  });

  test("an observer gets no link", async () => {
    const observer = projectAdmin();
    observer.memberships = [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }];
    await open(server(), `/projects/${IDS.project}/visits`, observer);
    expect((await projectMenu()).queryByRole("link", { name: "Visit plan" })).toBeNull();
  });

  test("Platform admin: a project of a client has «Visit plan» in its menu", async () => {
    await open(server(), `/tenants/${IDS.tenant}`, platformAdmin());
    await openSection("Demo Merch", "Visit plan");
    expect(await screen.findByRole("heading", { name: "Visit plan: Demo Merch" })).toBeTruthy();
  });
});

describe("plan for a day", () => {
  test("today by default: employee, order, outlet, address, template; filters go to the API", async () => {
    const fake = server();
    await open(fake);
    const table = await screen.findByRole("table", { name: "Planned visits" });
    // Template titles come from the current version.
    await within(table).findByText("Merchandising");
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toBe(
      "Anna Field1SHOP-1 · Shop SHOP-1Main st 1, WarsawMerchandising",
    );
    expect(rows[2]?.textContent).toBe("Boris Field—SHOP-2 · Shop SHOP-2GdańskauditNo visit form");
    expect(urls(fake, `GET ${BASE}/plan`)[0]?.searchParams.get("date")).toBe(
      localDate(new Date(), PROJECT.timezone),
    );
    expect(screen.queryByText(/Preview from the rules/)).toBeNull();

    const plan = region("Plan for a day");
    fireEvent.change(within(plan).getByLabelText("Date"), { target: { value: inDays(30) } });
    await userEvent.selectOptions(within(plan).getByLabelText("Employee"), BORIS.id);
    await waitFor(() => {
      const last = urls(fake, `GET ${BASE}/plan`).at(-1);
      expect(last?.searchParams.get("date")).toBe(inDays(30));
      expect(last?.searchParams.get("user_id")).toBe(BORIS.id);
    });
    expect(
      await screen.findByText(
        "Preview from the rules: days after today + 7 are not sent to phones yet.",
      ),
    ).toBeTruthy();
  });

  test("a day without visits says so", async () => {
    const fake = server().on(`GET ${BASE}/plan`, () =>
      json(200, { date: "2026-10-20", preview: false, visits: [] }),
    );
    await open(fake);
    expect(await screen.findByText("No visits planned for this day.")).toBeTruthy();
  });
});

describe("rules", () => {
  test("active rules with days, validity, template, order, status; filters go to the API", async () => {
    const fake = server();
    await open(fake);
    const table = await screen.findByRole("table", { name: "Rules" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1]?.textContent).toContain("Mon, Thu");
    expect(rows[1]?.textContent).toContain("From 20 Oct 2026");
    expect(rows[1]?.textContent).toContain("Any applicable");
    expect(rows[1]?.textContent).toContain("Active");
    expect(rows[2]?.textContent).toContain("Every 2 weeks: Fri");
    expect(rows[2]?.textContent).toContain("20 Oct 2026 – 31 Dec 2026");
    expect(rows[2]?.textContent).toContain("auditNo visit form");
    expect(urls(fake, `GET ${BASE}/plan-rules`)[0]?.searchParams.get("active")).toBe("true");

    const section = region("Rules");
    await userEvent.click(within(section).getByLabelText("Show deactivated"));
    expect(await within(table).findByText("Once: 21 Oct 2026")).toBeTruthy();
    expect(within(table).getByText("Inactive")).toBeTruthy();
    await userEvent.selectOptions(within(section).getByLabelText("Employee"), ANNA.id);
    await userEvent.type(within(section).getByLabelText("Search outlet"), "SHOP-2");
    await waitFor(() =>
      expect(within(within(section).getByLabelText("Outlet")).getAllByRole("option")).toHaveLength(
        2,
      ),
    );
    await userEvent.selectOptions(within(section).getByLabelText("Outlet"), SHOP2.id);
    await waitFor(() => {
      const last = urls(fake, `GET ${BASE}/plan-rules`).at(-1);
      expect(last?.searchParams.get("active")).toBeNull();
      expect(last?.searchParams.get("user_id")).toBe(ANNA.id);
      expect(last?.searchParams.get("outlet_id")).toBe(SHOP2.id);
      expect(last?.searchParams.get("offset")).toBe("0");
    });
  });

  test("no rules yet; no rules match a filter", async () => {
    await open(server([]));
    expect(await screen.findByText("No rules yet: add a rule or import a file.")).toBeTruthy();
    await userEvent.selectOptions(within(region("Rules")).getByLabelText("Employee"), ANNA.id);
    expect(await screen.findByText("No rules match.")).toBeTruthy();
  });

  test("paging over more than one page", async () => {
    const fake = server().on(`GET ${BASE}/plan-rules`, (r) => {
      const offset = Number(new URL(r.url).searchParams.get("offset"));
      return json(200, { total: 70, rules: [rule(offset + 1)] });
    });
    await open(fake);
    expect(await screen.findByText(`1–${PAGE_SIZE} of 70`)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText(`51–70 of 70`)).toBeTruthy();
  });

  test("Deactivate and Activate send active; a refusal is shown", async () => {
    const bodies: unknown[] = [];
    let refuse = false;
    const fake = server([RULES[0], { ...RULES[0], id: rule(9).id, active: false }] as typeof RULES)
      .on(`PATCH ${BASE}/plan-rules/${RULES[0]?.id}`, async (r) => {
        bodies.push(await r.json());
        return refuse ? refused(403, "Only admins keep the plan") : json(200, RULES[0]);
      })
      .on(`PATCH ${BASE}/plan-rules/${rule(9).id}`, async (r) => {
        bodies.push(await r.json());
        return json(200, RULES[0]);
      });
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Deactivate rule of SHOP-1" }));
    expect((await screen.findByRole("status")).textContent).toContain(
      "Deactivated the rule of SHOP-1",
    );
    await userEvent.click(within(region("Rules")).getByLabelText("Show deactivated"));
    await userEvent.click(await screen.findByRole("button", { name: "Activate rule of SHOP-1" }));
    expect((await screen.findByRole("status")).textContent).toContain(
      "Activated the rule of SHOP-1",
    );
    expect(bodies).toEqual([{ active: false }, { active: true }]);
    // The plan and the rules are read again after a change.
    await waitFor(() => expect(urls(fake, `GET ${BASE}/plan`).length).toBeGreaterThan(1));

    refuse = true;
    await userEvent.click(screen.getByRole("button", { name: "Deactivate rule of SHOP-1" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only admins keep the plan");
  });
});

describe("the rule form", () => {
  test("New rule: checks first, then the request; the form closes", async () => {
    let sent: unknown;
    const fake = server().on(`POST ${BASE}/plan-rules`, async (r) => {
      sent = await r.json();
      return json(201, RULES[0]);
    });
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New rule" }));
    const form = screen.getByRole("form", { name: "Rule form" });
    await userEvent.click(within(form).getByRole("button", { name: "Create rule" }));
    expect(within(form).getByText("Choose an employee")).toBeTruthy();
    expect(within(form).getByText("Choose an outlet")).toBeTruthy();
    expect(within(form).getByText("Choose at least one day")).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${BASE}/plan-rules`);

    await userEvent.selectOptions(within(form).getByLabelText("Employee"), ANNA.id);
    await userEvent.type(within(form).getByLabelText("Search outlet"), "SHOP-1");
    await waitFor(() =>
      expect(within(within(form).getByLabelText("Outlet")).getAllByRole("option")).toHaveLength(2),
    );
    await userEvent.selectOptions(within(form).getByLabelText("Outlet"), SHOP1.id);
    await userEvent.click(within(form).getByLabelText("Thu"));
    await userEvent.click(within(form).getByLabelText("Mon"));
    await userEvent.click(within(form).getByLabelText("Sun"));
    await userEvent.click(within(form).getByLabelText("Sun"));
    await userEvent.clear(within(form).getByLabelText("Every N weeks"));
    await userEvent.type(within(form).getByLabelText("Every N weeks"), "2");
    fireEvent.change(within(form).getByLabelText("Valid from"), {
      target: { value: "2026-11-02" },
    });
    fireEvent.change(within(form).getByLabelText("Valid to"), { target: { value: "2026-12-31" } });
    const template = within(form).getByLabelText("Template");
    expect(
      within(template)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Any applicable", "Merchandising", "promo"]);
    await userEvent.selectOptions(template, "merch");
    await userEvent.type(within(form).getByLabelText("Order in the day"), "3");
    await userEvent.click(within(form).getByRole("button", { name: "Create rule" }));

    expect((await screen.findByRole("status")).textContent).toBe("Rule created.");
    expect(sent).toEqual({
      user_id: ANNA.id,
      outlet_id: SHOP1.id,
      weekdays: [1, 4],
      cycle_weeks: 2,
      valid_from: "2026-11-02",
      valid_to: "2026-12-31",
      template_key: "merch",
      position: 3,
    });
    expect(screen.queryByRole("form", { name: "Rule form" })).toBeNull();
    await waitFor(() => expect(urls(fake, `GET ${BASE}/plan-rules`).length).toBeGreaterThan(1));
  });

  test("one visit: the API refusal of its date shows at the date; others at their fields", async () => {
    const messages = [
      "body/valid_from A one-off visit needs its date",
      "body/outlet_id The outlet is deactivated",
      "Something else",
    ];
    const fake = server().on(`POST ${BASE}/plan-rules`, () => refused(400, messages.shift() ?? ""));
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "New rule" }));
    const form = screen.getByRole("form", { name: "Rule form" });
    await userEvent.selectOptions(within(form).getByLabelText("Employee"), BORIS.id);
    await waitFor(() =>
      expect(within(within(form).getByLabelText("Outlet")).getAllByRole("option")).toHaveLength(3),
    );
    await userEvent.selectOptions(within(form).getByLabelText("Outlet"), SHOP2.id);
    await userEvent.click(within(form).getByLabelText("One visit"));
    expect(within(form).queryByLabelText("Mon")).toBeNull();
    const date = within(form).getByLabelText("Date");
    expect((date as HTMLInputElement).value).toBe(localDate(new Date(), PROJECT.timezone));
    fireEvent.change(date, { target: { value: "2026-11-05" } });

    const submit = within(form).getByRole("button", { name: "Create rule" });
    await userEvent.click(submit);
    expect(await within(form).findByText("A one-off visit needs its date")).toBeTruthy();
    expect(date.getAttribute("aria-invalid")).toBe("true");
    await userEvent.click(submit);
    expect(await within(form).findByText("The outlet is deactivated")).toBeTruthy();
    expect(within(form).getByLabelText("Outlet").getAttribute("aria-invalid")).toBe("true");
    await userEvent.click(submit);
    expect(await within(form).findByText("Something else")).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Rule form" })).toBeNull();
  });

  test("Edit: employee and outlet only read; a dropped template stays a choice", async () => {
    let sent: unknown;
    const fake = server().on(`PATCH ${BASE}/plan-rules/${RULES[1]?.id}`, async (r) => {
      sent = await r.json();
      return json(200, RULES[1]);
    });
    await open(fake);
    await userEvent.click(await screen.findByRole("button", { name: "Edit rule of SHOP-2" }));
    const form = screen.getByRole("form", { name: "Rule form" });
    expect(screen.getByText("Edit rule")).toBeTruthy();
    const of = within(form).getByLabelText("Rule of");
    expect(of.textContent).toBe("Employee: Boris FieldOutlet: SHOP-2 · Shop SHOP-2");
    expect(within(form).queryByLabelText("Employee")).toBeNull();
    const template = within(form).getByLabelText("Template") as HTMLSelectElement;
    expect(template.value).toBe("audit");
    expect(template.selectedOptions[0]?.textContent).toBe("audit (not in the current version)");
    expect((within(form).getByLabelText("Fri") as HTMLInputElement).checked).toBe(true);
    await userEvent.type(within(form).getByLabelText("Order in the day"), "x");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(within(form).getByText("A whole number from 0 to 1000000")).toBeTruthy();
    await userEvent.clear(within(form).getByLabelText("Order in the day"));
    await userEvent.type(within(form).getByLabelText("Order in the day"), "4");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe("Rule saved.");
    expect(sent).toEqual({
      weekdays: [5],
      cycle_weeks: 2,
      valid_from: "2026-10-20",
      valid_to: "2026-12-31",
      template_key: "audit",
      position: 4,
    });
  });
});

describe("import", () => {
  test("the counters and the rows with errors are shown; the rules are read again", async () => {
    let sent: { format: string } | undefined;
    const fake = server().on(`POST ${BASE}/plan-rules/import`, async (r) => {
      sent = await r.json();
      return json(200, {
        created: 3,
        deactivated: 1,
        unchanged: 2,
        errors: [
          {
            row: 4,
            column: "outlet_code",
            code: "unknown_outlet",
            message: "No outlet with this code",
          },
        ],
      });
    });
    await open(fake);
    expect(
      await screen.findByText(/Rows of one employee and outlet replace that pair's active rules\./),
    ).toBeTruthy();
    const file = new File(["user_email,outlet_code,weekdays\n"], "plan.csv", { type: "text/csv" });
    await userEvent.upload(screen.getByLabelText("Rules file"), file);
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Created: 3, deactivated: 1, unchanged: 2, rows with errors: 1",
    );
    expect(sent?.format).toBe("csv");
    expect(screen.getByRole("table", { name: "Rows with errors" }).textContent).toContain(
      "No outlet with this code",
    );
    await waitFor(() => expect(urls(fake, `GET ${BASE}/plan-rules`).length).toBeGreaterThan(1));
  });
});

test("no published version: only «Any applicable»; no field workers yet", async () => {
  const fake = server()
    .on(`GET ${BASE}/config-versions`, () => json(200, { current_version: null, versions: [] }))
    .on(`GET ${BASE}/field-workers`, () => json(200, []));
  await open(fake);
  await userEvent.click(await screen.findByRole("button", { name: "New rule" }));
  const form = screen.getByRole("form", { name: "Rule form" });
  expect(within(form).getByText("The project has no field workers yet.")).toBeTruthy();
  const template = within(form).getByLabelText("Template");
  expect(
    within(template)
      .getAllByRole("option")
      .map((o) => o.textContent),
  ).toEqual(["Any applicable"]);
});
