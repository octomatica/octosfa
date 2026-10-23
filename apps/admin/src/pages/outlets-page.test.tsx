// Outlets screen (task 1.5, S1-3, S1-4, S1-I2): import, list, assignments, on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import { PAGE_SIZE } from "@/features/list-controls";
import type { Api } from "@/lib/api";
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
const WORKER = { id: "0c000000-0000-4000-8000-000000000005", name: "Anna Field" };

const outlet = (code: string, overrides: object = {}) => ({
  id: `0e000000-0000-4000-8000-${code.padStart(12, "0")}`,
  external_code: code,
  name: `Shop ${code}`,
  address: "Main st 1",
  city: "Warsaw",
  region: null,
  chain: null,
  channel: null,
  latitude: 52.23,
  longitude: 21.01,
  geofence_radius_m: null,
  timezone: "Europe/Warsaw",
  attributes: {},
  active: true,
  assignees: [],
  ...overrides,
});

const OUTLETS = `GET ${API}/projects/${IDS.project}/outlets`;

function server(outlets = [outlet("1"), outlet("2", { assignees: [WORKER], active: false })]) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(OUTLETS, () => json(200, { total: outlets.length, outlets }))
    .on(`GET ${API}/projects/${IDS.project}/field-workers`, () => json(200, [WORKER]));
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/outlets`,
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

const outletRequests = (fake: FakeServer) =>
  fake.requests
    .filter((r) => `${r.method} ${new URL(r.url).pathname}` === OUTLETS)
    .map((r) => new URL(r.url));

describe("navigation", () => {
  test("Project admin: «Outlets» in the menu of a project", async () => {
    const fake = server();
    const history = await open(fake, "/projects");
    await openSection("Demo Merch", "Outlets");
    expect(await screen.findByRole("heading", { name: "Outlets: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/outlets`);
  });

  test("an observer gets no link", async () => {
    const observer = projectAdmin();
    observer.memberships = [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }];
    await open(server(), `/projects/${IDS.project}/visits`, observer);
    expect((await projectMenu()).queryByRole("link", { name: "Outlets" })).toBeNull();
  });

  test("Platform admin: a project of a client has «Outlets» in its menu", async () => {
    await open(server(), `/tenants/${IDS.tenant}`, platformAdmin());
    await openSection("Demo Merch", "Outlets");
    expect(await screen.findByRole("heading", { name: "Outlets: Demo Merch" })).toBeTruthy();
  });
});

describe("list", () => {
  test("outlets with field worker and status; search and the filter go to the API", async () => {
    const fake = server();
    await open(fake);
    const table = await screen.findByRole("table", { name: "Outlets" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("Shop 1");
    expect(rows[1]?.textContent).toContain("—");
    expect(rows[1]?.textContent).toContain("Active");
    expect(rows[2]?.textContent).toContain("Anna Field");
    expect(rows[2]?.textContent).toContain("Inactive");

    await userEvent.type(screen.getByLabelText("Search outlets"), "kyiv");
    await userEvent.click(screen.getByLabelText("Without field worker"));
    await waitFor(() => {
      const last = outletRequests(fake).at(-1);
      expect(last?.searchParams.get("search")).toBe("kyiv");
      expect(last?.searchParams.get("unassigned")).toBe("true");
      expect(last?.searchParams.get("offset")).toBe("0");
    });
  });

  test("no outlets yet: asked to import", async () => {
    await open(server([]));
    expect(await screen.findByText("No outlets yet: import a file or add an outlet.")).toBeTruthy();
  });

  test("paging over more than one page", async () => {
    const fake = new FakeServer()
      .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
      .on(`GET ${API}/projects/${IDS.project}/field-workers`, () => json(200, []))
      .on(OUTLETS, (r) => {
        const offset = Number(new URL(r.url).searchParams.get("offset"));
        return json(200, { total: 120, outlets: [outlet(String(offset + 1))] });
      });
    await open(fake);
    expect(await screen.findByText(`1–${PAGE_SIZE} of 120`)).toBeTruthy();
    expect(screen.getByText("The project has no field workers yet.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByText(`101–120 of 120`)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText(`51–100 of 120`)).toBeTruthy();
  });

  test("a list that fails to load says so", async () => {
    const fake = server().on(OUTLETS, () =>
      refused(403, "Only Platform admin and the Project admin manage outlets"),
    );
    await open(fake);
    expect(
      await screen.findByText(
        "Could not load: Only Platform admin and the Project admin manage outlets",
      ),
    ).toBeTruthy();
  });
});

describe("assignments", () => {
  test("assign the chosen field worker to the selected outlets, then unassign", async () => {
    const bodies: { path: string; body: unknown }[] = [];
    const record = (changed: number) => async (r: Request) => {
      bodies.push({ path: new URL(r.url).pathname, body: await r.json() });
      return json(200, { changed });
    };
    const fake = server()
      .on(`POST ${API}/projects/${IDS.project}/assignments`, record(2))
      .on(`POST ${API}/projects/${IDS.project}/assignments/remove`, record(1));
    await open(fake);
    const assign = await screen.findByRole("button", { name: "Assign field worker" });
    expect((assign as HTMLButtonElement).disabled).toBe(true);

    await userEvent.click(await screen.findByLabelText("Select all on this page"));
    expect(screen.getByText("2 selected")).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText("Field worker"), WORKER.id);
    await userEvent.click(assign);
    expect(await screen.findByText("Assigned to 2 outlets")).toBeTruthy();
    expect(bodies[0]).toEqual({
      path: `${API}/projects/${IDS.project}/assignments`,
      body: { user_id: WORKER.id, outlet_ids: [outlet("1").id, outlet("2").id] },
    });
    expect(screen.getByText("0 selected")).toBeTruthy();
    // The list is reloaded after a change.
    await waitFor(() => expect(outletRequests(fake).length).toBeGreaterThan(1));

    await userEvent.click(screen.getByLabelText("Select 2"));
    await userEvent.click(screen.getByLabelText("Select 1"));
    await userEvent.click(screen.getByLabelText("Select 1"));
    await userEvent.click(screen.getByRole("button", { name: "Unassign" }));
    expect(await screen.findByText("Unassigned 1 outlet")).toBeTruthy();
    expect(bodies[1]).toEqual({
      path: `${API}/projects/${IDS.project}/assignments/remove`,
      body: { outlet_ids: [outlet("2").id] },
    });
  });

  test("a refused assignment is shown", async () => {
    const fake = server().on(`POST ${API}/projects/${IDS.project}/assignments`, () =>
      refused(400, "body/user_id Not a field worker of this project"),
    );
    await open(fake);
    await userEvent.click(await screen.findByLabelText("Select 1"));
    await userEvent.selectOptions(screen.getByLabelText("Field worker"), WORKER.id);
    await userEvent.click(screen.getByRole("button", { name: "Assign field worker" }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "body/user_id Not a field worker of this project",
    );
    // Selecting everything twice clears the selection.
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    await userEvent.click(screen.getByLabelText("Select all on this page"));
    expect(screen.getByText("0 selected")).toBeTruthy();
  });
});

describe("import", () => {
  const file = (name: string, text: string) => new File([text], name, { type: "text/csv" });

  test("the file goes to the API as base64; the result and the rows with errors are shown", async () => {
    let sent: { format: string; content_base64: string } | undefined;
    const fake = server().on(`POST ${API}/projects/${IDS.project}/outlets/import`, async (r) => {
      sent = await r.json();
      return json(200, {
        created: 2,
        updated: 1,
        unchanged: 0,
        errors: [
          { row: 3, column: "name", code: "required", message: "The outlet name is required" },
          { row: 3, column: "latitude", code: "invalid_number", message: "Not a number" },
          { row: 5, code: "duplicate_code", message: "The same code is already in row 2" },
        ],
      });
    });
    await open(fake);
    const text = "external_code,name\nA-1,Магазин\n";
    await userEvent.upload(await screen.findByLabelText("Outlet file"), file("outlets.CSV", text));
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Created: 2, updated: 1, unchanged: 0, rows with errors: 2",
    );
    expect(sent?.format).toBe("csv");
    const bytes = Uint8Array.from(atob(sent?.content_base64 ?? ""), (c) => c.charCodeAt(0));
    expect(new TextDecoder().decode(bytes)).toBe(text);
    const errors = screen.getByRole("table", { name: "Rows with errors" });
    expect(within(errors).getAllByRole("row")).toHaveLength(4);
    expect(errors.textContent).toContain("The outlet name is required");
    await waitFor(() => expect(outletRequests(fake).length).toBeGreaterThan(1));
  });

  test("not CSV or XLSX: refused without a request", async () => {
    const fake = server();
    await open(fake);
    await userEvent.upload(await screen.findByLabelText("Outlet file"), file("outlets.xls", "x"), {
      applyAccept: false,
    });
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Choose a .csv or .xlsx file");
    expect(fake.calls().some((c) => c.endsWith("/import"))).toBe(false);
  });

  test("larger than 10 MB: refused without a request", async () => {
    await open(server());
    const big = file("big.csv", "x");
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    await userEvent.upload(await screen.findByLabelText("Outlet file"), big);
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The file is larger than 10 MB");
  });

  test.each([
    [refused(400, "Required columns are missing: name"), "Required columns are missing: name"],
    [
      new TypeError("Failed to fetch"),
      "Cannot reach the server. Check your connection and try again.",
    ],
  ])("a refused file says why (%#)", async (response, message) => {
    const fake = server().on(`POST ${API}/projects/${IDS.project}/outlets/import`, () => {
      if (response instanceof Error) throw response;
      return response;
    });
    await open(fake);
    await userEvent.upload(await screen.findByLabelText("Outlet file"), file("o.xlsx", "x"));
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    expect((await screen.findByRole("alert")).textContent).toBe(message);
  });

  test("the template is downloaded as a CSV file", async () => {
    const createObjectURL = vi.fn(() => "blob:template");
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(server());
    await userEvent.click(await screen.findByRole("button", { name: "Download template" }));
    expect(click).toHaveBeenCalledOnce();
    const anchor = click.mock.contexts[0] as HTMLAnchorElement;
    expect(anchor.download).toBe("outlets-template.csv");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:template");
    click.mockRestore();
  });
});
