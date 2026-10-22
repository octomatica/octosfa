// The section «App versions» (task 7.7, S7-7, ADR-0069 п. 12–15) on a fake API: who sees it, the
// table with badges and notes, the warning about devices below the minimum, the form of Platform
// admin and the confirmation of a new minimum.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import type { AppRelease, AppReleaseList } from "@/lib/app-versions";
import type { SessionUser } from "@/lib/session";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  platformAdmin,
  projectAdmin,
  refused,
  sessionBody,
  user,
} from "@/testing/fake-api";

const API = "/api/admin/v1";

const release = (n: number, overrides: Partial<AppRelease> = {}): AppRelease => ({
  id: `0f000000-0000-4000-8000-00000000000${n}`,
  version: "1.1.0",
  build: 45,
  platforms: ["android", "ios"],
  status: "released",
  released_at: "2026-10-20",
  notes: "",
  min_supported: false,
  play_store_url: null,
  app_store_url: null,
  created_at: "2026-10-20T08:00:00.000Z",
  updated_at: "2026-10-20T08:00:00.000Z",
  latest: false,
  devices_on_version: 0,
  devices_below_version: 0,
  ...overrides,
});

const LIST: AppReleaseList = {
  releases: [
    release(3, {
      version: "1.2.0",
      build: 50,
      status: "testing",
      released_at: null,
      platforms: ["android"],
      notes: "Beta of the new home",
    }),
    release(2, {
      latest: true,
      notes:
        "## Faster sync\n\n- Photos upload in the background\n- <b>bold</b> [docs](https://example.test/notes)",
      devices_on_version: 2,
      devices_below_version: 3,
    }),
    release(1, {
      version: "1.0.0",
      build: 40,
      released_at: "2026-10-01",
      min_supported: true,
      devices_on_version: 3,
      devices_below_version: 0,
    }),
  ],
  min_app_version: "1.0.0",
  latest_version: "1.1.0",
  devices: {
    scope: "all",
    below_minimum: [
      { project_id: IDS.otherProject, project_name: "Demo Audit", tenant_name: "Demo", devices: 1 },
      { project_id: IDS.project, project_name: "Demo Merch", tenant_name: "Demo", devices: 3 },
    ],
  },
};

const observer = () =>
  user({
    email: "obs@example.test",
    memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" }],
  });

function server(list: AppReleaseList = LIST) {
  return new FakeServer()
    .on(`GET ${API}/tenants`, () => json(200, []))
    .on(`GET ${API}/projects`, () => json(200, []))
    .on(`GET ${API}/app-releases`, () => json(200, list));
}

async function open(fake: FakeServer, u: SessionUser, path = "/app-versions") {
  const body = sessionBody(u);
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const bodies = (fake: FakeServer, call: string) =>
  Promise.all(
    fake.requests
      .filter((r) => `${r.method} ${new URL(r.url).pathname}` === call)
      .map((r) => r.clone().json()),
  );

const rowOf = (table: HTMLElement, version: string) => {
  const row = within(table).getByText(version).closest("tr");
  if (!row) throw new Error(`no row ${version}`);
  return row;
};

describe("App versions", () => {
  test("Platform admin: the menu link, versions newest first with badges, notes and devices", async () => {
    await open(server(), platformAdmin(), "/tenants");
    await userEvent.click(await screen.findByRole("link", { name: "App versions" }));
    const table = await screen.findByRole("table", { name: "Releases" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]?.textContent)).toEqual([
      "1.2.0 build 50",
      "1.1.0 build 45Latest",
      "1.0.0 build 40Minimum supported",
    ]);
    const beta = rowOf(table, "1.2.0");
    expect(within(beta).getByText("Android")).toBeTruthy();
    expect(within(beta).getByText("Testing")).toBeTruthy();
    expect(within(beta).getByText("—")).toBeTruthy();
    expect(within(rowOf(table, "1.0.0")).getByText("1 Oct 2026")).toBeTruthy();
    expect(within(rowOf(table, "1.1.0")).getByText("Android, iOS")).toBeTruthy();
    expect(screen.getByText("in every project", { exact: false })).toBeTruthy();

    // Notes folded to the first line; «More» shows the Markdown, raw HTML stays out.
    const notes = rowOf(table, "1.1.0");
    expect(within(notes).getByText("Faster sync")).toBeTruthy();
    expect(within(notes).queryByText("Photos upload in the background")).toBeNull();
    await userEvent.click(
      within(notes).getByRole("button", { name: "More of the notes of 1.1.0" }),
    );
    expect(within(notes).getByRole("heading", { name: "Faster sync" })).toBeTruthy();
    expect(within(notes).getByText("Photos upload in the background")).toBeTruthy();
    const link = within(notes).getByRole("link", { name: "docs" });
    expect(link.getAttribute("target")).toBe("_blank");
    expect(notes.querySelector("b")).toBeNull();
    // No «More» for notes of one line.
    expect(within(beta).queryByRole("button", { name: /More/ })).toBeNull();
  });

  test("Platform admin: the warning by client and project, with the users of each", async () => {
    await open(server(), platformAdmin());
    const warning = await screen.findByRole("region", { name: "Devices below the minimum" });
    expect(warning.textContent).toContain("older than 1.0.0");
    const items = within(warning).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual([
      "Demo Audit (Demo): 1 device needs an update · Users and their devices",
      "Demo Merch (Demo): 3 devices need an update · Users and their devices",
    ]);
    expect(
      within(items[1] as HTMLElement)
        .getByRole("link", { name: "Users and their devices" })
        .getAttribute("href"),
    ).toBe(`/projects/${IDS.project}/users`);
  });

  test("Project admin reads with devices of their project, cannot add or edit", async () => {
    const own: AppReleaseList = {
      ...LIST,
      devices: { scope: "own", below_minimum: [LIST.devices.below_minimum[1] as never] },
    };
    await open(server(own), projectAdmin());
    const table = await screen.findByRole("table", { name: "Releases" });
    expect(within(table).queryByRole("button", { name: /Edit/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add release" })).toBeNull();
    expect(screen.getByText("in your projects", { exact: false })).toBeTruthy();
    const warning = screen.getByRole("region", { name: "Devices below the minimum" });
    expect(within(warning).getByRole("listitem").textContent).toBe(
      "Demo Merch: 3 devices need an update · Users and their devices",
    );
  });

  test("the observer reads; the warning has no link to users they cannot open", async () => {
    const own: AppReleaseList = {
      ...LIST,
      devices: { scope: "own", below_minimum: [LIST.devices.below_minimum[1] as never] },
    };
    await open(server(own), observer());
    expect(await screen.findByRole("link", { name: "App versions" })).toBeTruthy();
    const warning = await screen.findByRole("region", { name: "Devices below the minimum" });
    expect(within(warning).getByRole("listitem").textContent).toBe(
      "Demo Merch: 3 devices need an update",
    );
    expect(screen.queryByRole("button", { name: "Add release" })).toBeNull();
  });

  test("a supervisor has no link and is sent home", async () => {
    const supervisor = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" }],
    });
    const fake = server();
    const history = await open(fake, supervisor);
    await waitFor(() => expect(history.location.pathname).toBe("/projects"));
    expect(screen.queryByRole("link", { name: "App versions" })).toBeNull();
    expect(fake.calls()).not.toContain(`GET ${API}/app-releases`);
  });

  test("nothing yet: no warning, no minimum", async () => {
    await open(
      server({
        releases: [],
        min_app_version: "0.0.0",
        latest_version: null,
        devices: { scope: "all", below_minimum: [] },
      }),
      platformAdmin(),
    );
    expect(await screen.findByText("No releases yet.")).toBeTruthy();
    expect(screen.getByText("None released yet")).toBeTruthy();
    expect(screen.getByText("None")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Devices below the minimum" })).toBeNull();
  });

  test("Platform admin adds a release; a taken version is shown at its field", async () => {
    let taken = true;
    const fake = server().on(`POST ${API}/app-releases`, () =>
      taken
        ? refused(409, "body/version A release with this version already exists")
        : json(201, release(4, { version: "1.3.0" })),
    );
    await open(fake, platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Add release" }));
    const form = screen.getByRole("form", { name: "New release" });
    expect(within(form).queryByLabelText("Minimum supported")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Add release" }));
    expect(within(form).getByText("Version is required")).toBeTruthy();
    expect(fake.calls()).not.toContain(`POST ${API}/app-releases`);

    await userEvent.type(within(form).getByLabelText("Version"), "1.3.0");
    await userEvent.type(within(form).getByLabelText("Build"), "51");
    await userEvent.click(within(form).getByLabelText("iOS"));
    await userEvent.selectOptions(within(form).getByLabelText("Status"), "released");
    await userEvent.clear(within(form).getByLabelText("Release date"));
    await userEvent.type(within(form).getByLabelText("Release date"), "2026-10-22");
    await userEvent.type(within(form).getByLabelText("Release notes (Markdown)"), "New home");
    await userEvent.click(within(form).getByRole("button", { name: "Add release" }));
    expect(
      await within(form).findByText("A release with this version already exists"),
    ).toBeTruthy();

    taken = false;
    await userEvent.click(within(form).getByRole("button", { name: "Add release" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "New release" })).toBeNull());
    expect(await bodies(fake, `POST ${API}/app-releases`)).toEqual([
      expect.anything(),
      {
        version: "1.3.0",
        build: 51,
        platforms: ["android"],
        status: "released",
        released_at: "2026-10-22",
        notes: "New home",
      },
    ]);
    expect(fake.calls().filter((c) => c === `GET ${API}/app-releases`)).toHaveLength(2);
  });

  test("Platform admin marks the minimum after confirming the devices it affects", async () => {
    const fake = server().on(`PATCH ${API}/app-releases/${release(2).id}`, () =>
      json(200, release(2, { min_supported: true })),
    );
    await open(fake, platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Edit 1.1.0" }));
    const form = screen.getByRole("form", { name: "Release 1.1.0" });
    await userEvent.click(within(form).getByLabelText("Minimum supported"));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    const confirm = within(form).getByRole("group", { name: "Confirm the minimum" });
    expect(confirm.textContent).toContain("3 devices in use are older than 1.1.0.");
    expect(fake.calls()).not.toContain(`PATCH ${API}/app-releases/${release(2).id}`);

    await userEvent.click(within(confirm).getByRole("button", { name: "Back" }));
    expect(within(form).queryByRole("group", { name: "Confirm the minimum" })).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await userEvent.click(
      within(form).getByRole("button", { name: "Yes, make 1.1.0 the minimum" }),
    );
    await waitFor(() => expect(screen.queryByRole("form", { name: "Release 1.1.0" })).toBeNull());
    expect(await bodies(fake, `PATCH ${API}/app-releases/${release(2).id}`)).toEqual([
      { min_supported: true },
    ]);
  });

  test("the minimum is only for a released version; nothing changed sends nothing", async () => {
    const fake = server();
    await open(fake, platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Edit 1.2.0" }));
    const form = screen.getByRole("form", { name: "Release 1.2.0" });
    const minimum = within(form).getByLabelText("Minimum supported") as HTMLInputElement;
    expect(minimum.disabled).toBe(true);
    expect(within(form).getByText("Only a released version can be the minimum.")).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Release 1.2.0" })).toBeNull());
    expect(fake.calls().some((c) => c.startsWith("PATCH"))).toBe(false);
  });

  test("the current minimum is not withdrawn silently: the admin unchecks it first", async () => {
    const id = release(1).id;
    const fake = server().on(`PATCH ${API}/app-releases/${id}`, () =>
      json(200, release(1, { status: "withdrawn" })),
    );
    await open(fake, platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Edit 1.0.0" }));
    const form = screen.getByRole("form", { name: "Release 1.0.0" });
    await userEvent.selectOptions(within(form).getByLabelText("Status"), "withdrawn");
    const minimum = within(form).getByLabelText("Minimum supported") as HTMLInputElement;
    expect(minimum.checked).toBe(true);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(
      within(form).getByText(
        "This is the minimum supported version: uncheck Minimum supported to change its status",
      ),
    ).toBeTruthy();
    expect(fake.calls()).not.toContain(`PATCH ${API}/app-releases/${id}`);

    await userEvent.click(minimum);
    expect(minimum.disabled).toBe(true);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("form", { name: "Release 1.0.0" })).toBeNull());
    expect(await bodies(fake, `PATCH ${API}/app-releases/${id}`)).toEqual([
      { status: "withdrawn", min_supported: false },
    ]);
  });

  test("a refusal of the API shows at the checkbox", async () => {
    const id = release(2).id;
    const fake = server().on(`PATCH ${API}/app-releases/${id}`, () =>
      refused(
        409,
        "body/min_supported Another version was marked the minimum at the same time: reload and retry",
      ),
    );
    await open(fake, platformAdmin());
    await userEvent.click(await screen.findByRole("button", { name: "Edit 1.1.0" }));
    const form = screen.getByRole("form", { name: "Release 1.1.0" });
    await userEvent.click(within(form).getByLabelText("Minimum supported"));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await userEvent.click(
      within(form).getByRole("button", { name: "Yes, make 1.1.0 the minimum" }),
    );
    expect(
      await within(form).findByText(
        "Another version was marked the minimum at the same time: reload and retry",
      ),
    ).toBeTruthy();
    await userEvent.click(within(form).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("form", { name: "Release 1.1.0" })).toBeNull();
  });
});
