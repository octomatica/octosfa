// The card of a user (task 4.4, S4-5): edit, reset password, deactivate and reactivate, remove,
// devices with «Revoke», on a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { ProjectUser, ProjectUserDevice } from "@/lib/users";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";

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

const TOP = member(9, { role: "supervisor", name: "Tom Top" });
const SUPERVISOR = member(10, { role: "supervisor", name: "Sam Super", supervisor_id: TOP.id });
const WORKER = member(11, { name: "Ann Field", supervisor_id: SUPERVISOR.id });
const ME = member(1, { id: IDS.user, role: "project_admin", name: "Me Admin" });

const PHONE: ProjectUserDevice = {
  id: "0d000000-0000-4000-8000-000000000001",
  model: "Pixel 8",
  os_version: "Android 15",
  app_version: "0.4.0",
  last_sign_in_at: "2026-10-21T06:30:00.000Z",
  revoked_at: null,
};
const OLD_PHONE: ProjectUserDevice = {
  ...PHONE,
  id: "0d000000-0000-4000-8000-000000000002",
  model: "Galaxy A14",
  revoked_at: "2026-10-20T10:00:00.000Z",
};

function server(users: ProjectUser[] = [TOP, SUPERVISOR, WORKER, ME]) {
  let list = users;
  const fake = new FakeServer()
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${USERS}`, () => json(200, list));
  for (const u of users) fake.on(`GET ${USERS}/${u.id}/devices`, () => json(200, []));
  return {
    fake,
    /** Replace a user in the list the next read returns. */
    set(user: ProjectUser) {
      list = list.map((u) => (u.id === user.id ? user : u));
    },
  };
}

async function open(fake: FakeServer, userId: string) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({
    initialEntries: [`/projects/${IDS.project}/users/${userId}`],
  });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const bodiesOf = (fake: FakeServer, route: string) =>
  Promise.all(
    fake.requests
      .filter((r) => `${r.method} ${new URL(r.url).pathname}` === route)
      .map((r) => r.text()),
  );

describe("card", () => {
  test("details of the user; an unknown id", async () => {
    const { fake } = server();
    await open(fake, WORKER.id);
    expect(await screen.findByRole("heading", { name: "Ann Field" })).toBeTruthy();
    expect(screen.getByText("user11@example.test")).toBeTruthy();
    expect(screen.getAllByText("Sam Super").length).toBeGreaterThan(0);
    expect(await screen.findByText("No phone has signed in yet.")).toBeTruthy();
  });

  test("a user not in the list", async () => {
    const { fake } = server();
    await open(fake, id(99));
    expect((await screen.findByRole("alert")).textContent).toBe("No such user in this project.");
  });

  test("a deactivated user still uploading", async () => {
    const off = {
      ...WORKER,
      deactivated_at: "2026-10-20T08:00:00.000Z",
      upload_until: "2099-10-27T08:00:00.000Z",
    };
    const { fake } = server([TOP, SUPERVISOR, off, ME]);
    await open(fake, WORKER.id);
    expect(
      (await screen.findByText(/^Deactivated \(uploads\) since 20 Oct 2026, 10:00/)).textContent,
    ).toContain("uploads unsent visits until 27 Oct 2099");
  });
});

describe("edit", () => {
  test("a new supervisor: only it is sent", async () => {
    const { fake } = server();
    fake.on(`PATCH ${USERS}/${WORKER.id}`, () =>
      json(200, { user: { ...WORKER, supervisor_id: TOP.id }, moved_reports: [] }),
    );
    await open(fake, WORKER.id);
    const form = await screen.findByRole("form", { name: "User" });
    // Not the user, and active supervisors only.
    await userEvent.selectOptions(within(form).getByLabelText("Supervisor"), TOP.id);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe("Saved.");
    expect(await bodiesOf(fake, `PATCH ${USERS}/${WORKER.id}`)).toEqual([
      JSON.stringify({ supervisor_id: TOP.id }),
    ]);
  });

  test("O.9: «Can create orders» of a field worker; a supervisor has no such box", async () => {
    const { fake } = server();
    fake.on(`PATCH ${USERS}/${WORKER.id}`, () =>
      json(200, { user: { ...WORKER, can_order: true }, moved_reports: [] }),
    );
    await open(fake, WORKER.id);
    const form = await screen.findByRole("form", { name: "User" });
    const box = within(form).getByRole("checkbox", { name: /Can create orders/ });
    expect((box as HTMLInputElement).checked).toBe(false);
    await userEvent.click(box);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe("Saved.");
    expect(await bodiesOf(fake, `PATCH ${USERS}/${WORKER.id}`)).toEqual([
      JSON.stringify({ can_order: true }),
    ]);
    await userEvent.selectOptions(within(form).getByLabelText("Role"), "supervisor");
    expect(within(form).queryByRole("checkbox", { name: /Can create orders/ })).toBeNull();
  });

  test("nothing changed: nothing sent", async () => {
    const { fake } = server();
    await open(fake, WORKER.id);
    const form = await screen.findByRole("form", { name: "User" });
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Nothing to save: no field changed.",
    );
    expect(fake.calls()).not.toContain(`PATCH ${USERS}/${WORKER.id}`);
  });

  test("a role the account cannot get: the refusal is shown on the form", async () => {
    const message =
      "This user cannot get this role here: a field worker or supervisor is a member of exactly one project";
    const observer = member(31, { role: "observer", name: "Olga Observer" });
    const { fake } = server([TOP, observer, ME]);
    fake.on(`PATCH ${USERS}/${observer.id}`, () => refused(409, message));
    await open(fake, observer.id);
    const form = await screen.findByRole("form", { name: "User" });
    await userEvent.selectOptions(within(form).getByLabelText("Role"), "field_worker");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByText(message)).toBeTruthy();
  });

  test("a supervisor made a field worker: new role, reports moved", async () => {
    const { fake } = server();
    fake.on(`PATCH ${USERS}/${SUPERVISOR.id}`, () =>
      json(200, {
        user: { ...SUPERVISOR, role: "field_worker" },
        moved_reports: [WORKER.id],
      }),
    );
    await open(fake, SUPERVISOR.id);
    const form = await screen.findByRole("form", { name: "User" });
    expect(within(form).getByLabelText("Supervisor").textContent).not.toContain("Sam Super");
    await userEvent.selectOptions(within(form).getByLabelText("Role"), "field_worker");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("status")).textContent).toBe(
      "Saved. Sam Super signs in again with the new role. 1 direct report moved to Tom Top.",
    );
    expect(await bodiesOf(fake, `PATCH ${USERS}/${SUPERVISOR.id}`)).toEqual([
      JSON.stringify({ role: "field_worker" }),
    ]);
  });

  test("a cycle: under the supervisor field", async () => {
    const { fake } = server();
    fake.on(`PATCH ${USERS}/${TOP.id}`, () =>
      refused(
        409,
        "body/supervisor_id Cycle in the org structure: this supervisor reports to the user",
      ),
    );
    await open(fake, TOP.id);
    const form = await screen.findByRole("form", { name: "User" });
    await userEvent.selectOptions(within(form).getByLabelText("Supervisor"), SUPERVISOR.id);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(
      await within(form).findByText(
        "Cycle in the org structure: this supervisor reports to the user",
      ),
    ).toBeTruthy();
  });

  test("oneself: role locked, no deactivation, no removal", async () => {
    const { fake } = server();
    await open(fake, ME.id);
    const form = await screen.findByRole("form", { name: "User" });
    expect((within(form).getByLabelText("Role") as HTMLSelectElement).disabled).toBe(true);
    expect(within(form).getByText("You cannot change your own role.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Deactivate" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole("button", { name: "Remove from project" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe("account actions", () => {
  test("reset password: asks, then shows the new password once", async () => {
    const { fake } = server();
    fake.on(`POST ${USERS}/${WORKER.id}/reset-password`, () =>
      json(200, { password: "eeee3333ffff" }),
    );
    await open(fake, WORKER.id);
    await userEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    const ask = screen.getByRole("group", { name: "Reset password" });
    expect(ask.textContent).toContain("signed out on every phone");
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(fake.calls()).not.toContain(`POST ${USERS}/${WORKER.id}/reset-password`);

    await userEvent.click(screen.getByRole("button", { name: "Reset password" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reset password" }));
    const dialog = await screen.findByRole("dialog", { name: "New password of Ann Field" });
    expect((within(dialog).getByLabelText("Password") as HTMLInputElement).value).toBe(
      "eeee3333ffff",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("a shared account: the API's refusal is shown", async () => {
    const { fake } = server();
    fake.on(`POST ${USERS}/${WORKER.id}/reset-password`, () =>
      refused(
        409,
        "The account is also a member of other projects: only Platform admin changes it",
      ),
    );
    await open(fake, WORKER.id);
    await userEvent.click(await screen.findByRole("button", { name: "Reset password" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reset password" }));
    expect((await screen.findByRole("alert")).textContent).toContain("only Platform admin");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("deactivate, then reactivate", async () => {
    const { fake, set } = server();
    const off = { ...WORKER, deactivated_at: "2026-10-21T09:00:00.000Z" };
    fake
      .on(`POST ${USERS}/${WORKER.id}/deactivate`, () => {
        set(off);
        return json(200, off);
      })
      .on(`POST ${USERS}/${WORKER.id}/reactivate`, () => {
        set(WORKER);
        return json(200, WORKER);
      });
    await open(fake, WORKER.id);
    await userEvent.click(await screen.findByRole("button", { name: "Deactivate" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, deactivate" }));
    expect((await screen.findByRole("status")).textContent).toBe("Ann Field is deactivated.");
    await userEvent.click(await screen.findByRole("button", { name: "Reactivate" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, reactivate" }));
    expect((await screen.findByRole("status")).textContent).toBe("Ann Field can sign in again.");
    expect(await screen.findByRole("button", { name: "Deactivate" })).toBeTruthy();
  });

  test("an observer is removed from the project", async () => {
    const observer = member(30, { role: "observer", name: "Olga Observer" });
    const { fake } = server([TOP, observer, ME]);
    fake.on(`DELETE ${USERS}/${observer.id}`, () => new Response(null, { status: 204 }));
    const history = await open(fake, observer.id);
    await userEvent.click(await screen.findByRole("button", { name: "Remove from project" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, remove from project" }));
    await waitFor(() => expect(history.location.pathname).toBe(`/projects/${IDS.project}/users`));
  });

  test("a field worker cannot be removed, only deactivated", async () => {
    const { fake } = server();
    await open(fake, WORKER.id);
    expect(await screen.findByRole("button", { name: "Deactivate" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove from project" })).toBeNull();
  });
});

describe("devices", () => {
  test("phones with their sign-in; revoke asks and marks the phone", async () => {
    const { fake } = server();
    let devices = [PHONE, OLD_PHONE];
    fake
      .on(`GET ${USERS}/${WORKER.id}/devices`, () => json(200, devices))
      .on(`POST ${USERS}/${WORKER.id}/devices/${PHONE.id}/revoke`, () => {
        devices = [{ ...PHONE, revoked_at: "2026-10-21T11:00:00.000Z" }, OLD_PHONE];
        return json(200, devices[0]);
      });
    await open(fake, WORKER.id);
    const table = await screen.findByRole("table", { name: "Devices" });
    const rows = within(table).getAllByRole("row");
    expect(rows[1]?.textContent).toContain("Pixel 8");
    expect(rows[1]?.textContent).toContain("21 Oct 2026, 08:30");
    expect(rows[2]?.textContent).toContain("Revoked 20 Oct 2026, 12:00");

    await userEvent.click(within(table).getByRole("button", { name: "Revoke" }));
    expect(within(table).getByRole("group", { name: "Revoke" }).textContent).toContain(
      "Visits not sent from it are lost",
    );
    await userEvent.click(within(table).getByRole("button", { name: "Revoke Pixel 8" }));
    expect(await within(table).findByText("Revoked 21 Oct 2026, 13:00")).toBeTruthy();
  });

  test("a refused revoke is shown", async () => {
    const { fake } = server();
    fake
      .on(`GET ${USERS}/${WORKER.id}/devices`, () => json(200, [PHONE]))
      .on(`POST ${USERS}/${WORKER.id}/devices/${PHONE.id}/revoke`, () =>
        refused(409, "only Platform admin changes it"),
      );
    await open(fake, WORKER.id);
    await userEvent.click(await screen.findByRole("button", { name: "Revoke" }));
    await userEvent.click(screen.getByRole("button", { name: "Revoke Pixel 8" }));
    expect((await screen.findByRole("alert")).textContent).toBe("only Platform admin changes it");
  });
});
