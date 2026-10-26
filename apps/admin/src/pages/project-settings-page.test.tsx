// Project settings screen (tasks 2.6 and 3.6, ADR-0031 п. 8): the switch «Mark the rest: on shelf»,
// the correction window and the reminder, cancellation reasons, the questions of reports (5.7) — on
// a fake API.
import { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory } from "@tanstack/react-router";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, test } from "vitest";
import { App } from "@/app";
import type { Api } from "@/lib/api";
import {
  FakeServer,
  fakeApi,
  IDS,
  json,
  projectAdmin,
  refused,
  sessionBody,
} from "@/testing/fake-api";
import { openSection } from "@/testing/project-menu";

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
const SETTINGS = `${API}/projects/${IDS.project}/settings`;
const REASONS = `${API}/projects/${IDS.project}/cancel-reasons`;
const REPORT_SETTINGS = `${API}/projects/${IDS.project}/report-settings`;
const RETENTION = `${API}/projects/${IDS.project}/photo-retention`;
const MESSENGER = `${API}/projects/${IDS.project}/messenger-settings`;
const LOCATION = `${API}/projects/${IDS.project}/location-settings`;

type Param = {
  key: string | null;
  label: string | null;
  candidates: { key: string; label: string }[];
};
const reportSettings = (): Record<"availability" | "price" | "rrp" | "promo", Param> & {
  hide_staff_names: boolean;
} => ({
  hide_staff_names: false,
  availability: {
    key: "on_shelf",
    label: "On shelf?",
    candidates: [{ key: "on_shelf", label: "On shelf?" }],
  },
  price: {
    key: null,
    label: null,
    candidates: [
      { key: "shelf_price", label: "Shelf price" },
      { key: "promo_price", label: "Promo price" },
    ],
  },
  rrp: { key: null, label: null, candidates: [{ key: "rrp", label: "RRP" }] },
  // Chosen earlier, gone from the current template.
  promo: { key: "old_promo", label: "Old promo", candidates: [] },
});

type Reason = { id: string; key: string; name: string; active: boolean };
const reason = (n: number, key: string, name: string, active = true): Reason => ({
  id: `0a000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  key,
  name,
  active,
});

function server(initial = false) {
  let settings = {
    mark_rest_on_shelf: initial,
    edit_window_hours: 0,
    sync_reminder_time: "19:00",
    price_hint: false,
  };
  const report = reportSettings();
  const reasons: Reason[] = [
    reason(1, "no_access", "No access"),
    reason(2, "outlet_closed", "Outlet closed"),
    reason(3, "old_reason", "Old reason", false),
  ];
  let retention = {
    months: 12,
    deletion_started: true,
    next_deletion: { date: "2027-01-15", count: 120 },
  };
  let messenger = {
    enabled: true,
    retention_months: 12,
    media_retention_months: 3,
    team_chats_enabled: true,
    announcements_enabled: true,
  };
  let location = { enabled: false, retention_days: 90 };
  const fake = new FakeServer()
    .on(`GET ${LOCATION}`, () => json(200, location))
    .on(`PATCH ${LOCATION}`, async (request) => {
      location = { ...location, ...((await request.json()) as object) };
      return json(200, location);
    })
    .on(`GET ${MESSENGER}`, () => json(200, messenger))
    .on(`GET ${MESSENGER}/preview`, (request) => {
      const q = new URL(request.url).searchParams;
      const retention = Number(q.get("retention_months"));
      const media = Number(q.get("media_retention_months"));
      return json(200, {
        retention_months: retention,
        media_retention_months: media,
        shorter: true,
        messages:
          retention < messenger.retention_months ? { date: "2026-11-05", count: 1240 } : null,
        files: media < messenger.media_retention_months ? { date: "2026-11-05", count: 1 } : null,
      });
    })
    .on(`PUT ${MESSENGER}`, async (request) => {
      messenger = { ...messenger, ...((await request.json()) as object) };
      return json(200, messenger);
    })
    .on(`GET ${RETENTION}`, () => json(200, retention))
    .on(`GET ${RETENTION}/preview`, (request) => {
      const months = Number(new URL(request.url).searchParams.get("months"));
      return json(200, {
        months,
        shorter: months < retention.months,
        soon: months < retention.months ? { date: "2026-11-05", count: 1240 } : null,
        next_deletion: { date: "2026-11-05", count: 1240 },
      });
    })
    .on(`PUT ${RETENTION}`, async (request) => {
      const { months } = (await request.json()) as { months: number };
      retention = { ...retention, months };
      return json(200, retention);
    })
    .on(`GET ${API}/projects/${IDS.project}`, () => json(200, PROJECT))
    .on(`GET ${API}/tenants/${IDS.tenant}/projects`, () => json(200, [PROJECT]))
    .on(`GET ${SETTINGS}`, () => json(200, settings))
    .on(`PATCH ${SETTINGS}`, async (request) => {
      settings = { ...settings, ...((await request.json()) as object) };
      return json(200, settings);
    })
    .on(`GET ${REASONS}`, () => json(200, reasons))
    .on(`GET ${REPORT_SETTINGS}`, () => json(200, report))
    .on(`PATCH ${REPORT_SETTINGS}`, async (request) => {
      const { hide_staff_names: hide, ...body } = (await request.json()) as Record<
        string,
        string | null
      > & { hide_staff_names?: boolean };
      if (body.rrp === "rrp") return refused(400, "body/rrp is not an SKU attribute");
      if (hide !== undefined) report.hide_staff_names = hide;
      for (const [param, key] of Object.entries(body)) {
        const p = report[param as "availability" | "price" | "rrp" | "promo"];
        p.key = key;
        p.label = p.candidates.find((c) => c.key === key)?.label ?? (key === null ? null : p.label);
      }
      return json(200, report);
    })
    .on(`POST ${REASONS}`, async (request) => {
      const body = (await request.json()) as { key: string; name: string };
      if (reasons.some((r) => r.key === body.key)) {
        return refused(409, "body/key This key is already used in the project");
      }
      const created = reason(reasons.length + 1, body.key, body.name);
      reasons.push(created);
      return json(201, created);
    });
  // The fake routes by exact path: one PATCH route per reason id it may hand out.
  for (let n = 1; n <= 9; n++) {
    const id = reason(n, "", "").id;
    fake.on(`PATCH ${REASONS}/${id}`, async (request) => {
      const target = reasons.find((r) => r.id === id);
      if (!target) return refused(404, "Not found");
      Object.assign(target, (await request.json()) as object);
      return json(200, target);
    });
  }
  return fake;
}

async function open(fake: FakeServer, path = `/projects/${IDS.project}/settings`) {
  const body = sessionBody(projectAdmin());
  fake.on(`POST ${API}/auth/login`, () => json(200, body));
  const api: Api = fakeApi(fake);
  await api.signIn(body.user.email, "pw");
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<App api={api} queryClient={queryClient} history={history} />);
  return history;
}

const patches = (fake: FakeServer) =>
  Promise.all(
    fake.requests
      .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === SETTINGS)
      .map((r) => r.json()),
  );

describe("project settings", () => {
  test("«Settings» in the menu of a project", async () => {
    const history = await open(server(), "/projects");
    await openSection("Demo Merch", "Settings");
    await waitFor(() =>
      expect(history.location.pathname).toBe(`/projects/${IDS.project}/settings`),
    );
    expect(await screen.findByText("Project settings: Demo Merch")).toBeTruthy();
  });

  test("the switch shows the flag, turns it on and off", async () => {
    const fake = server();
    await open(fake);
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    expect((toggle as HTMLInputElement).checked).toBe(false);
    await userEvent.click(toggle);
    await waitFor(() => expect((toggle as HTMLInputElement).checked).toBe(true));
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    await userEvent.click(toggle);
    await waitFor(() => expect((toggle as HTMLInputElement).checked).toBe(false));
    expect(await patches(fake)).toEqual([
      { mark_rest_on_shelf: true },
      { mark_rest_on_shelf: false },
    ]);
  });

  test("a flag already on is shown on", async () => {
    await open(server(true));
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    expect((toggle as HTMLInputElement).checked).toBe(true);
  });

  test("a refused save keeps the old value and says why", async () => {
    const fake = server().on(`PATCH ${SETTINGS}`, () => refused(403, "Not allowed here"));
    await open(fake);
    const toggle = await screen.findByRole("switch", { name: /Mark the rest: on shelf/ });
    await userEvent.click(toggle);
    expect(await screen.findByText("Could not save: Not allowed here")).toBeTruthy();
    expect((toggle as HTMLInputElement).checked).toBe(false);
  });

  test("a refused load is shown", async () => {
    await open(server().on(`GET ${SETTINGS}`, () => refused(403, "Only admins")));
    expect(await screen.findByText("Could not load: Only admins")).toBeTruthy();
  });
});

describe("corrections and reminder (task 3.6)", () => {
  test("shows the saved values and saves both together", async () => {
    const fake = server();
    await open(fake);
    const window = (await screen.findByLabelText("Correction window")) as HTMLSelectElement;
    const reminder = screen.getByLabelText("Reminder about visits not sent") as HTMLInputElement;
    expect(window.selectedOptions[0]?.textContent).toBe("Until midnight of the visit day");
    expect(reminder.value).toBe("19:00");
    const save = within(screen.getByRole("form", { name: "Corrections and reminder" })).getByRole(
      "button",
      {
        name: "Save",
      },
    );
    expect((save as HTMLButtonElement).disabled).toBe(true);

    await userEvent.selectOptions(window, "3");
    expect(window.selectedOptions[0]?.textContent).toBe("Until 03:00 the next day");
    await userEvent.clear(reminder);
    await userEvent.type(reminder, "18:30");
    await userEvent.click(save);
    expect(await screen.findByText("Saved")).toBeTruthy();
    expect(await patches(fake)).toEqual([{ edit_window_hours: 3, sync_reminder_time: "18:30" }]);
    expect((save as HTMLButtonElement).disabled).toBe(true);
  });

  test("a refused save says why", async () => {
    await open(server().on(`PATCH ${SETTINGS}`, () => refused(400, "body/edit_window_hours Bad")));
    await userEvent.selectOptions(await screen.findByLabelText("Correction window"), "1");
    await userEvent.click(
      within(screen.getByRole("form", { name: "Corrections and reminder" })).getByRole("button", {
        name: "Save",
      }),
    );
    expect(await screen.findByText("Could not save: body/edit_window_hours Bad")).toBeTruthy();
  });
});

describe("cancellation reasons (task 3.6)", () => {
  const list = () => screen.findByRole("list", { name: "Cancellation reasons" });

  test("lists reasons with keys; the inactive one is marked", async () => {
    await open(server());
    const reasons = await list();
    const rows = within(reasons).getAllByRole("listitem");
    expect(rows.map((r) => r.getAttribute("aria-label"))).toEqual([
      "No access",
      "Outlet closed",
      "Old reason",
    ]);
    expect(within(rows[0] as HTMLElement).getByText("no_access")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByText("Inactive")).toBeTruthy();
    expect(within(rows[2] as HTMLElement).getByRole("button", { name: "Activate" })).toBeTruthy();
  });

  test("adds a reason with the key from its name", async () => {
    const fake = server();
    await open(fake);
    await list();
    await userEvent.type(screen.getByLabelText("New reason"), "No stock (warehouse)");
    expect((screen.getByLabelText("Key") as HTMLInputElement).value).toBe("no_stock_warehouse");
    await userEvent.click(screen.getByRole("button", { name: "Add reason" }));
    expect(await within(await list()).findByText("No stock (warehouse)")).toBeTruthy();
    expect((screen.getByLabelText("New reason") as HTMLInputElement).value).toBe("");
    const posts = fake.requests.filter(
      (r) => r.method === "POST" && r.url.endsWith("/cancel-reasons"),
    );
    expect(await Promise.all(posts.map((r) => r.json()))).toEqual([
      { key: "no_stock_warehouse", name: "No stock (warehouse)" },
    ]);
  });

  test("a taken or bad key is shown at the key, and nothing is sent", async () => {
    const fake = server();
    await open(fake);
    await list();
    await userEvent.type(screen.getByLabelText("New reason"), "No access");
    expect(screen.getByText("This key is already used here")).toBeTruthy();
    await userEvent.clear(screen.getByLabelText("Key"));
    await userEvent.type(screen.getByLabelText("Key"), "1st");
    await userEvent.click(screen.getByRole("button", { name: "Add reason" }));
    expect(
      screen.getByText("Lowercase letters, digits and _, starting with a letter"),
    ).toBeTruthy();
    expect(
      fake.requests.some((r) => r.method === "POST" && r.url.endsWith("/cancel-reasons")),
    ).toBe(false);
  });

  test("a key refused by the API is shown at the key", async () => {
    await open(
      server().on(`POST ${REASONS}`, () =>
        refused(409, "body/key This key is already used in the project"),
      ),
    );
    await list();
    await userEvent.type(screen.getByLabelText("New reason"), "Brand new");
    await userEvent.click(screen.getByRole("button", { name: "Add reason" }));
    expect(await screen.findByText("This key is already used in the project")).toBeTruthy();
  });

  test("renames and deactivates a reason", async () => {
    const fake = server();
    await open(fake);
    const row = within(await list()).getAllByRole("listitem")[1] as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Rename" }));
    const input = within(row).getByLabelText("Name of outlet_closed");
    await userEvent.clear(input);
    await userEvent.type(input, "Shop closed");
    await userEvent.click(within(row).getByRole("button", { name: "Save" }));
    const renamed = await within(await list()).findByRole("listitem", { name: "Shop closed" });
    await userEvent.click(within(renamed).getByRole("button", { name: "Deactivate" }));
    await waitFor(() => expect(within(renamed).getByText("Inactive")).toBeTruthy());
    const sent = await Promise.all(
      fake.requests
        .filter((r) => r.method === "PATCH" && r.url.includes("/cancel-reasons/"))
        .map((r) => r.json()),
    );
    expect(sent).toEqual([{ name: "Shop closed" }, { active: false }]);
  });

  test("deactivating the last active reason is refused with the reason", async () => {
    await open(
      server().on(`PATCH ${REASONS}/${reason(1, "", "").id}`, () =>
        refused(
          409,
          "body/active At least one reason must stay active, otherwise phones cannot cancel a visit",
        ),
      ),
    );
    const row = within(await list()).getAllByRole("listitem")[0] as HTMLElement;
    await userEvent.click(within(row).getByRole("button", { name: "Deactivate" }));
    expect(
      await within(row).findByText(
        "At least one reason must stay active, otherwise phones cannot cancel a visit",
      ),
    ).toBeTruthy();
  });
});

describe("reports block (5.7)", () => {
  const form = () => screen.findByRole("form", { name: "Reports" });

  test("shows the chosen questions; a choice gone from the template stays listed", async () => {
    await open(server());
    const reports = await form();
    expect(
      (within(reports).getByLabelText("Availability question") as HTMLSelectElement).value,
    ).toBe("on_shelf");
    expect(
      (within(reports).getByLabelText("Shelf price question") as HTMLSelectElement).value,
    ).toBe("");
    const promo = within(reports).getByLabelText("Promo period question") as HTMLSelectElement;
    expect(promo.value).toBe("old_promo");
    expect(
      within(promo).getByRole("option", { name: "Old promo (not in the current template)" }),
    ).toBeTruthy();
    expect(within(reports).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(
      true,
    );
  });

  test("saves every field; a choice can be cleared", async () => {
    const fake = server();
    await open(fake);
    const reports = await form();
    await userEvent.selectOptions(
      within(reports).getByLabelText("Shelf price question"),
      "shelf_price",
    );
    await userEvent.selectOptions(within(reports).getByLabelText("Availability question"), "");
    await userEvent.click(within(reports).getByRole("button", { name: "Save" }));
    expect(await within(reports).findByText("Saved")).toBeTruthy();
    const sent = await Promise.all(
      fake.requests
        .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === REPORT_SETTINGS)
        .map((r) => r.json()),
    );
    expect(sent).toEqual([
      { availability: null, price: "shelf_price", rrp: null, promo: "old_promo" },
    ]);
  });

  test("a refused choice shows the API's reason", async () => {
    await open(server());
    const reports = await form();
    await userEvent.selectOptions(
      within(reports).getByLabelText("Recommended price (SKU attribute)"),
      "rrp",
    );
    await userEvent.click(within(reports).getByRole("button", { name: "Save" }));
    expect(
      await within(reports).findByText("Could not save: body/rrp is not an SKU attribute"),
    ).toBeTruthy();
  });

  test("the last price hint is switched on and off (5.12)", async () => {
    const fake = server();
    await open(fake);
    const hint = await screen.findByRole("switch", { name: /Last price hint/ });
    expect((hint as HTMLInputElement).checked).toBe(false);
    await userEvent.click(hint);
    await waitFor(() => expect((hint as HTMLInputElement).checked).toBe(true));
    expect(await patches(fake)).toEqual([{ price_hint: true }]);
  });

  test("«Hide staff names from the client» is switched on and off (5.11)", async () => {
    const fake = server();
    await open(fake);
    const hide = await screen.findByRole("switch", { name: /Hide staff names from the client/ });
    expect((hide as HTMLInputElement).checked).toBe(false);
    await userEvent.click(hide);
    await waitFor(() => expect((hide as HTMLInputElement).checked).toBe(true));
    await userEvent.click(hide);
    await waitFor(() => expect((hide as HTMLInputElement).checked).toBe(false));
    const sent = await Promise.all(
      fake.requests
        .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === REPORT_SETTINGS)
        .map((r) => r.json()),
    );
    expect(sent).toEqual([{ hide_staff_names: true }, { hide_staff_names: false }]);
  });

  test("settings that fail to load", async () => {
    const fake = server().on(`GET ${REPORT_SETTINGS}`, () => refused(500, "boom"));
    await open(fake);
    expect(await screen.findByText("Could not load: boom")).toBeTruthy();
  });
});

describe("photo retention (task 7.4, В3)", () => {
  const puts = (fake: FakeServer) =>
    Promise.all(
      fake.requests
        .filter((r) => r.method === "PUT" && new URL(r.url).pathname === RETENTION)
        .map((r) => r.json()),
    );

  test("shows the term and the next deletion; a longer term is saved at once", async () => {
    const fake = server();
    await open(fake);
    const months = (await screen.findByLabelText("Photo retention, months")) as HTMLInputElement;
    expect(months.value).toBe("12");
    expect(screen.getByText("Next deletion: 15 Jan 2027 — 120 photos")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Photo retention" });
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    await userEvent.clear(months);
    await userEvent.type(months, "24");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect(await puts(fake)).toEqual([{ months: 24 }]));
    expect(await within(form).findByText("Saved")).toBeTruthy();
    expect(fake.calls()).not.toContain(`GET ${RETENTION}/preview`);
  });

  test("a shorter term asks to confirm with the photos and the day; Cancel keeps it", async () => {
    const fake = server();
    await open(fake);
    const months = (await screen.findByLabelText("Photo retention, months")) as HTMLInputElement;
    await userEvent.clear(months);
    await userEvent.type(months, "6");
    const form = screen.getByRole("form", { name: "Photo retention" });
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Shorten photo retention" });
    expect(confirm.textContent).toContain(
      "Photos will be kept 6 months after upload. 1 240 photos will be deleted on 5 Nov 2026. Deleted photos cannot be restored.",
    );
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await puts(fake)).toEqual([]);

    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Shorten retention",
      }),
    );
    await waitFor(async () => expect(await puts(fake)).toEqual([{ months: 6 }]));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  test("a term out of bounds cannot be saved", async () => {
    await open(server());
    const months = (await screen.findByLabelText("Photo retention, months")) as HTMLInputElement;
    await userEvent.clear(months);
    await userEvent.type(months, "121");
    expect(screen.getByText("From 1 to 120 months")).toBeTruthy();
    const form = screen.getByRole("form", { name: "Photo retention" });
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  });
});

describe("messenger (M.9)", () => {
  const messengerPuts = (fake: FakeServer) =>
    Promise.all(
      fake.requests
        .filter((r) => r.method === "PUT" && new URL(r.url).pathname === MESSENGER)
        .map((r) => r.clone().json()),
    );

  test("shows the switch, the terms and the flags; turning off and a flag are saved together", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Messenger" });
    const toggle = within(form).getByRole("switch", { name: "On" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    expect((within(form).getByLabelText("Keep messages, months") as HTMLInputElement).value).toBe(
      "12",
    );
    expect(
      (within(form).getByLabelText("Keep chat photos and files, months") as HTMLInputElement).value,
    ).toBe("3");
    const announcements = within(form).getByRole("checkbox", {
      name: "“Announcements” channel for the whole project; only the office writes",
    }) as HTMLInputElement;
    expect(announcements.checked).toBe(true);
    const save = within(form).getByRole("button", { name: "Save" });
    expect(save.hasAttribute("disabled")).toBe(true);

    await userEvent.click(toggle);
    expect(within(form).getByText(/Chats are hidden from everyone/)).toBeTruthy();
    await userEvent.click(announcements);
    await userEvent.click(save);
    await waitFor(async () =>
      expect(await messengerPuts(fake)).toEqual([
        {
          enabled: false,
          retention_months: 12,
          media_retention_months: 3,
          team_chats_enabled: true,
          announcements_enabled: false,
        },
      ]),
    );
    expect(await within(form).findByText("Saved")).toBeTruthy();
    expect(fake.calls()).not.toContain(`GET ${MESSENGER}/preview`);
    expect(toggle.checked).toBe(false);

    await userEvent.click(toggle);
    await userEvent.click(save);
    await waitFor(async () => expect(await messengerPuts(fake)).toHaveLength(2));
    expect((await messengerPuts(fake))[1]).toMatchObject({ enabled: true });
  });

  test("shorter terms ask to confirm with what is deleted and the day; Cancel keeps them", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Messenger" });
    const messages = within(form).getByLabelText("Keep messages, months");
    const files = within(form).getByLabelText("Keep chat photos and files, months");
    await userEvent.clear(messages);
    await userEvent.type(messages, "6");
    await userEvent.clear(files);
    await userEvent.type(files, "1");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    const confirm = await screen.findByRole("alertdialog", { name: "Shorten messenger retention" });
    expect(confirm.textContent).toContain(
      "Messages will be kept 6 months, photos and files 1 month. To be deleted on 5 Nov 2026: 1 240 messages. To be deleted on 5 Nov 2026: 1 photo or file. Deleted messages and files cannot be restored.",
    );
    expect((messages as HTMLInputElement).disabled).toBe(true);
    await userEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(await messengerPuts(fake)).toEqual([]);

    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Shorten retention",
      }),
    );
    await waitFor(async () =>
      expect(await messengerPuts(fake)).toEqual([
        {
          enabled: true,
          retention_months: 6,
          media_retention_months: 1,
          team_chats_enabled: true,
          announcements_enabled: true,
        },
      ]),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  test("a longer term is saved at once", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Messenger" });
    const messages = within(form).getByLabelText("Keep messages, months");
    await userEvent.clear(messages);
    await userEvent.type(messages, "24");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect(await messengerPuts(fake)).toEqual([
        expect.objectContaining({ retention_months: 24 }),
      ]),
    );
    expect(fake.calls()).not.toContain(`GET ${MESSENGER}/preview`);
  });

  test("terms out of bounds or files longer than messages cannot be saved", async () => {
    await open(server());
    const form = await screen.findByRole("form", { name: "Messenger" });
    const messages = within(form).getByLabelText("Keep messages, months");
    const files = within(form).getByLabelText("Keep chat photos and files, months");
    await userEvent.clear(files);
    await userEvent.type(files, "13");
    expect(
      within(form).getByText("Photos and files cannot be kept longer than messages"),
    ).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    await userEvent.clear(messages);
    expect(within(form).getAllByText("From 1 to 120 months")).toHaveLength(1);
    await userEvent.type(messages, "121");
    expect(within(form).getByText("From 1 to 120 months")).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  });

  test("a refused load and a refused save are shown", async () => {
    const fake = server().on(`GET ${MESSENGER}`, () => refused(403, "Only the office"));
    await open(fake);
    expect(await screen.findByText(/Only the office/)).toBeTruthy();

    const other = server().on(`PUT ${MESSENGER}`, () => refused(400, "Not now"));
    document.body.innerHTML = "";
    await open(other);
    const form = await screen.findByRole("form", { name: "Messenger" });
    await userEvent.click(within(form).getByRole("switch", { name: "On" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect(await within(form).findByRole("alert")).toBeTruthy();
  });
});

describe("location log (L.6, В1, В2, В6)", () => {
  const locationPatches = (fake: FakeServer) =>
    Promise.all(
      fake.requests
        .filter((r) => r.method === "PATCH" && new URL(r.url).pathname === LOCATION)
        .map((r) => r.clone().json()),
    );

  test("off by default; turning on warns about informing the staff and is saved with Save", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Location log" });
    const toggle = within(form).getByRole("switch", { name: "On" }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(within(form).getByText(/phones stop saving points/)).toBeTruthy();
    expect(within(form).queryByRole("note")).toBeNull();
    expect((within(form).getByLabelText("Keep points, days") as HTMLInputElement).value).toBe("90");

    await userEvent.click(toggle);
    expect(within(form).getByRole("note").textContent).toMatch(/tell the field workers/);
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () =>
      expect(await locationPatches(fake)).toEqual([{ enabled: true, retention_days: 90 }]),
    );
    await waitFor(() => expect(within(form).getByText("Saved")).toBeTruthy());
    // Saved on: the project is read again for the menu item «Day map».
    expect(fake.calls().filter((c) => c === `GET ${API}/projects/${IDS.project}`).length).toBe(2);
  });

  test("a shorter term asks to confirm, Cancel keeps it; a longer one is saved at once", async () => {
    const fake = server();
    await open(fake);
    const form = await screen.findByRole("form", { name: "Location log" });
    const days = within(form).getByLabelText("Keep points, days");
    await userEvent.clear(days);
    await userEvent.type(days, "30");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Shorten location log retention",
    });
    expect(dialog.textContent).toMatch(
      /more than 30 days ago will be deleted within an hour\. Deleted points cannot be restored/,
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(await locationPatches(fake)).toEqual([]);

    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await userEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Shorten retention",
      }),
    );
    await waitFor(async () =>
      expect(await locationPatches(fake)).toEqual([{ enabled: false, retention_days: 30 }]),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());

    await userEvent.clear(days);
    await userEvent.type(days, "120");
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await locationPatches(fake)).length).toBe(2));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  test("a term out of 7–365 cannot be saved", async () => {
    await open(server());
    const form = await screen.findByRole("form", { name: "Location log" });
    const days = within(form).getByLabelText("Keep points, days");
    await userEvent.clear(days);
    await userEvent.type(days, "6");
    expect(within(form).getByText("From 7 to 365 days")).toBeTruthy();
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
    await userEvent.clear(days);
    await userEvent.type(days, "366");
    expect(within(form).getByRole("button", { name: "Save" }).hasAttribute("disabled")).toBe(true);
  });

  test("a refused save is shown", async () => {
    const fake = server().on(`PATCH ${LOCATION}`, () => refused(403, "Forbidden"));
    await open(fake);
    const form = await screen.findByRole("form", { name: "Location log" });
    await userEvent.click(within(form).getByRole("switch", { name: "On" }));
    await userEvent.click(within(form).getByRole("button", { name: "Save" }));
    expect((await within(form).findByRole("alert")).textContent).toMatch(/Forbidden/);
  });
});
