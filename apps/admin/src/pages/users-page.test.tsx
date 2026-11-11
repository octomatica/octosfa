// Users screen (task 4.4, S4-2): list with filters, a new user with the password shown once,
// import with the file of passwords, on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, test, vi } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { ProjectUser } from "@/lib/users";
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
const USERS = `${API}/projects/${IDS.project}/users`;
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

const id = (n: number) => `0c000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const member = (n: number, overrides: Partial<ProjectUser> = {}): ProjectUser => ({
  id: id(n),
  email: `user${n}@example.test`,
  name: `User ${n}`,
  role: "field_worker",
  supervisor_id: null,
  can_order: false,
  deactivated_at: null,
  upload_until: null,
  created_at: "2026-10-21T08:00:00.000Z",
  ...overrides,
});

const SUPERVISOR = member(10, { role: "supervisor", name: "Sam Super" });
const WORKER = member(11, { name: "Ann Field", supervisor_id: SUPERVISOR.id });
const GONE = member(12, { name: "Bob Gone", deactivated_at: "2026-10-20T08:00:00.000Z" });

function server(users: ProjectUser[] = [SUPERVISOR, WORKER, GONE]) {
  return new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${USERS}`, () => json(200, users));
}

async function open(
  fake: FakeServer,
  path = `/projects/${IDS.project}/users`,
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

const bodiesOf = (fake: FakeServer, route: string) =>
  Promise.all(
    fake.requests
      .filter((r) => `${r.method} ${new URL(r.url).pathname}` === route)
      .map((r) => r.json()),
  );

afterEach(() => vi.restoreAllMocks());

describe("navigation", () => {
  test("Project admin: «Users» in the menu of a project", async () => {
    const history = await open(server(), "/projects");
    await openSection("Demo Merch", "Users");
    expect(await screen.findByRole("heading", { name: "Users: Demo Merch" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/users`);
  });

  test("a supervisor gets no link", async () => {
    const supervisor = projectAdmin();
    supervisor.memberships = [
      { tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" },
    ];
    await open(server(), `/projects/${IDS.project}/visits`, supervisor);
    expect((await projectMenu()).queryByRole("link", { name: "Users" })).toBeNull();
  });

  test("Platform admin: a project of a client has «Users» in its menu", async () => {
    await open(server(), `/tenants/${IDS.tenant}`, platformAdmin());
    await openSection("Demo Merch", "Users");
    expect(await screen.findByRole("heading", { name: "Users: Demo Merch" })).toBeTruthy();
  });

  test("the API refuses: the screen says so", async () => {
    const fake = server().on(`GET ${USERS}`, () => refused(403, "Only Platform admin"));
    await open(fake);
    expect((await screen.findByRole("alert")).textContent).toContain("Only Platform admin");
  });
});

describe("list", () => {
  test("users with role, supervisor and status; filters", async () => {
    await open(server());
    const table = await screen.findByRole("table", { name: "Users" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(4);
    expect(rows[1]?.textContent).toContain("Supervisor");
    expect(rows[2]?.textContent).toContain("Ann Field");
    expect(rows[2]?.textContent).toContain("Field worker");
    expect(rows[2]?.textContent).toContain("Sam Super");
    expect(rows[3]?.textContent).toContain("Deactivated");

    await userEvent.selectOptions(screen.getByLabelText("Supervisor filter"), SUPERVISOR.id);
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    await userEvent.selectOptions(screen.getByLabelText("Supervisor filter"), "none");
    await userEvent.selectOptions(screen.getByLabelText("Status filter"), "deactivated");
    expect(within(table).getAllByRole("row")[1]?.textContent).toContain("Bob Gone");
    await userEvent.selectOptions(screen.getByLabelText("Role filter"), "observer");
    expect(screen.getByText("No users match.")).toBeTruthy();
  });

  test("search and an empty project", async () => {
    await open(server([]));
    expect(await screen.findByText("No users yet: add a user or import a file.")).toBeTruthy();
  });

  test("search by email", async () => {
    await open(server());
    const table = await screen.findByRole("table", { name: "Users" });
    await userEvent.type(screen.getByLabelText("Search users"), "user12@");
    expect(within(table).getAllByRole("row")).toHaveLength(2);
  });

  test("a name opens the card", async () => {
    const fake = server().on(`GET ${USERS}/${WORKER.id}/devices`, () => json(200, []));
    const history = await open(fake);
    await userEvent.click(await screen.findByRole("link", { name: "Ann Field" }));
    expect(await screen.findByRole("heading", { name: "Ann Field" })).toBeTruthy();
    expect(history.location.pathname).toBe(`/projects/${IDS.project}/users/${WORKER.id}`);
  });
});

describe("new user", () => {
  test("a field worker with a supervisor: the password is shown once, with «Copy»", async () => {
    const created = member(20, { name: "New Worker", supervisor_id: SUPERVISOR.id });
    const fake = server().on(`POST ${USERS}`, () =>
      json(201, { user: created, password: "aaaa1111bbbb", existing: false }),
    );
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await open(fake);
    const form = await screen.findByRole("form", { name: "New user" });
    // The deactivated one is not offered.
    expect(within(form).getByLabelText("Supervisor").textContent).not.toContain("User 12");
    await userEvent.type(within(form).getByLabelText("Email"), " new@example.test ");
    await userEvent.type(within(form).getByLabelText("Name"), "New Worker");
    await userEvent.selectOptions(within(form).getByLabelText("Supervisor"), SUPERVISOR.id);
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));

    const dialog = await screen.findByRole("dialog", { name: "Password of New Worker" });
    expect((within(dialog).getByLabelText("Password") as HTMLInputElement).value).toBe(
      "aaaa1111bbbb",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith("aaaa1111bbbb");
    expect(within(dialog).getByRole("status").textContent).toBe("Copied to the clipboard.");

    // Closing the tab asks while the password is on screen.
    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);

    expect(await bodiesOf(fake, `POST ${USERS}`)).toEqual([
      {
        email: "new@example.test",
        name: "New Worker",
        role: "field_worker",
        supervisor_id: SUPERVISOR.id,
        can_order: false,
      },
    ]);
    // The form is empty for the next one.
    expect((within(form).getByLabelText("Email") as HTMLInputElement).value).toBe("");

    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  test("copy refused by the browser: copy by hand", async () => {
    const fake = server().on(`POST ${USERS}`, () =>
      json(201, { user: member(21), password: "aaaa1111bbbb", existing: false }),
    );
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
      configurable: true,
    });
    await open(fake);
    const form = await screen.findByRole("form", { name: "New user" });
    await userEvent.type(within(form).getByLabelText("Email"), "x@example.test");
    await userEvent.type(within(form).getByLabelText("Name"), "User 21");
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Copy" }));
    expect((await within(dialog).findByRole("status")).textContent).toContain("copy it by hand");
  });

  test("an existing account: added, the password stays", async () => {
    const fake = server().on(`POST ${USERS}`, () =>
      json(201, { user: member(22, { name: "Known Name" }), password: null, existing: true }),
    );
    await open(fake);
    const form = await screen.findByRole("form", { name: "New user" });
    await userEvent.type(within(form).getByLabelText("Email"), "user22@example.test");
    await userEvent.type(within(form).getByLabelText("Name"), "Other Name");
    await userEvent.selectOptions(within(form).getByLabelText("Role"), "observer");
    expect(within(form).queryByLabelText("Supervisor")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "user22@example.test already has an account: added to the project as Known Name, the password stays the same.",
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await bodiesOf(fake, `POST ${USERS}`))[0]).toMatchObject({
      role: "observer",
      supervisor_id: null,
    });
  });

  test("checks before sending, refusals next to the field", async () => {
    const fake = server().on(`POST ${USERS}`, () =>
      refused(409, "This email belongs to a user of another client: only Platform admin adds them"),
    );
    await open(fake);
    const form = await screen.findByRole("form", { name: "New user" });
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));
    expect(within(form).getByText("Email is required")).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${USERS}`);

    await userEvent.type(within(form).getByLabelText("Email"), "a@other.test");
    await userEvent.type(within(form).getByLabelText("Name"), "Someone");
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));
    expect(
      await within(form).findByText(
        "This email belongs to a user of another client: only Platform admin adds them",
      ),
    ).toBeTruthy();
    expect(within(form).getByLabelText("Email").getAttribute("aria-invalid")).toBe("true");
  });

  test("a supervisor the API refuses: under the supervisor field", async () => {
    const fake = server().on(`POST ${USERS}`, () =>
      refused(400, "body/supervisor_id Not a supervisor of this project"),
    );
    await open(fake);
    const form = await screen.findByRole("form", { name: "New user" });
    await userEvent.type(within(form).getByLabelText("Email"), "a@b.test");
    await userEvent.type(within(form).getByLabelText("Name"), "Someone");
    await userEvent.selectOptions(within(form).getByLabelText("Supervisor"), SUPERVISOR.id);
    await userEvent.click(within(form).getByRole("button", { name: "Add user" }));
    expect(await within(form).findByText("Not a supervisor of this project")).toBeTruthy();
  });
});

describe("import", () => {
  const RESULT = {
    created: 2,
    joined: 1,
    updated: 0,
    unchanged: 3,
    errors: [
      {
        row: 4,
        column: "supervisor_email",
        code: "unknown_supervisor",
        message: "No supervisor with this email",
      },
    ],
    credentials: [
      { row: 2, email: "a@example.test", name: "Ann", password: "aaaa1111bbbb" },
      { row: 3, email: "b@example.test", name: "Bob", password: "cccc2222dddd" },
    ],
  };

  async function importFile(fake: FakeServer) {
    const createObjectURL = vi.fn((_: Blob) => "blob:passwords");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    await open(fake);
    const input = await screen.findByLabelText("User file");
    await userEvent.upload(input, new File(["email,name,role\n"], "team.csv"));
    await userEvent.click(screen.getByRole("button", { name: "Import" }));
    return { createObjectURL, names };
  }

  test("counts, rows with errors and the passwords saved at once", async () => {
    const fake = server().on(`POST ${USERS}/import`, () => json(200, RESULT));
    const { createObjectURL, names } = await importFile(fake);

    expect((await screen.findByText(/^Created: 2/)).textContent).toBe(
      "Created: 2, existing accounts added: 1, updated: 0, unchanged: 3, rows with errors: 1",
    );
    expect(
      within(screen.getByRole("table", { name: "Rows with errors" })).getByText(
        "No supervisor with this email",
      ),
    ).toBeTruthy();

    const panel = screen.getByRole("region", { name: "Passwords of the import" });
    expect(panel.textContent).toContain("Passwords of 2 new users are saved to user-passwords-");
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^user-passwords-\d{4}-\d\d-\d\d-\d{4}\.csv$/);
    const csv = await (createObjectURL.mock.calls[0] as unknown as [Blob])[0].text();
    expect(csv).toContain("row,email,name,password");
    expect(csv).toContain("2,a@example.test,Ann,aaaa1111bbbb");

    const leave = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leave);
    expect(leave.defaultPrevented).toBe(true);

    await userEvent.click(within(panel).getByRole("button", { name: "Download again" }));
    expect(names).toEqual([names[0], names[0]]);
    await userEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("region", { name: "Passwords of the import" })).toBeNull();
  });

  test("nothing created: no file of passwords", async () => {
    const fake = server().on(`POST ${USERS}/import`, () =>
      json(200, { ...RESULT, created: 0, credentials: [] }),
    );
    const { names } = await importFile(fake);
    expect(await screen.findByText(/^Created: 0/)).toBeTruthy();
    expect(names).toEqual([]);
    expect(screen.queryByRole("region", { name: "Passwords of the import" })).toBeNull();
  });

  test("the template downloads", async () => {
    const createObjectURL = vi.fn((_: Blob) => "blob:template");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    await open(server());
    fireEvent.click(await screen.findByRole("button", { name: "Download template" }));
    await waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    const csv = await (createObjectURL.mock.calls[0] as unknown as [Blob])[0].text();
    expect(csv).toContain("email,name,role,supervisor_email");
  });
});
