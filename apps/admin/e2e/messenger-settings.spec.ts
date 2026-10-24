// Task M.9 (docs/scenarios/messenger.md, C-7, ADR-0104, ADR-0111): the section «Messenger» of the
// project settings end to end. A client «Talk» of its own is set up through the admin API as
// Platform admin: a project with a Project admin and a field worker. The Project admin turns the
// messenger on in the settings, writes into «Announcements», turns the channel off (the field worker
// no longer gets it), turns the messenger off (403) and on again with the channel: the message is
// still there. Touches no project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { ADMIN_API, adminLogin, call, goToSection, MOBILE_API, signIn } from "./api";
import { PASSWORD, USERS } from "./env";

const PA = "talk-pa@e2e.test";
const FIELD = "talk-field@e2e.test";

interface Talk {
  project: string;
  passwords: Record<string, string>;
}

async function seed(): Promise<Talk> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Talk" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Talk Chats", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  for (const [email, name, role] of [
    [PA, "Talk Admin", "project_admin"],
    [FIELD, "Talk Worker", "field_worker"],
  ] as const) {
    const created = await call<{ password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      { method: "POST", token, body: JSON.stringify({ email, name, role, supervisor_id: null }) },
    );
    passwords[email] = created.password ?? "";
  }
  return { project, passwords };
}

/** What the field worker's app gets for the chat list: the kinds, or the refusal. */
async function workerChats(talk: Talk): Promise<string[] | number> {
  const { access_token: token } = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: FIELD,
      password: talk.passwords[FIELD],
      device: {
        device_id: "e2e-talk",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.5.0",
      },
    }),
  });
  const res = await fetch(`${MOBILE_API}/projects/${talk.project}/chats`, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    await res.body?.cancel();
    return res.status;
  }
  const body = (await res.json()) as { chats: { kind: string }[] };
  return body.chats.map((c) => c.kind).sort();
}

async function saveMessenger(page: Page) {
  const form = page.getByRole("form", { name: "Messenger" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved")).toBeVisible();
}

test("the Project admin turns the messenger and «Announcements» off and on; messages stay", async ({
  page,
}) => {
  const talk = await seed();
  expect(await workerChats(talk)).toBe(403);

  await signIn(page, PA, talk.passwords[PA]);
  await page.getByRole("link", { name: "Talk Chats", exact: true }).click();
  await goToSection(page, "Settings");
  const form = page.getByRole("form", { name: "Messenger" });
  const toggle = form.getByRole("switch", { name: "On" });
  await expect(toggle).not.toBeChecked();
  await toggle.check();
  await saveMessenger(page);
  expect(await workerChats(talk)).toEqual(["announcements"]);

  // The Project admin writes into «Announcements».
  const { access_token: token } = await adminLogin(PA, talk.passwords[PA] ?? "");
  const chats = await call<{ chats: { id: string; kind: string }[] }>(
    `${ADMIN_API}/projects/${talk.project}/chats`,
    { token },
  );
  const channel = chats.chats.find((c) => c.kind === "announcements")?.id ?? "";
  await call(`${ADMIN_API}/projects/${talk.project}/chats/${channel}/messages/${randomUUID()}`, {
    method: "PUT",
    token,
    body: JSON.stringify({ text: "Meeting on Friday" }),
  });

  const announcements = form.getByRole("checkbox", { name: /Announcements/ });
  await announcements.uncheck();
  await saveMessenger(page);
  expect(await workerChats(talk)).toEqual([]);

  await toggle.uncheck();
  await expect(form.getByText(/Chats are hidden from everyone/)).toBeVisible();
  await saveMessenger(page);
  expect(await workerChats(talk)).toBe(403);

  // After a reload the saved values are shown.
  await page.reload();
  await expect(toggle).not.toBeChecked();
  await expect(announcements).not.toBeChecked();
  await toggle.check();
  await announcements.check();
  await saveMessenger(page);
  expect(await workerChats(talk)).toEqual(["announcements"]);
  const history = await call<{ messages: { text: string }[] }>(
    `${ADMIN_API}/projects/${talk.project}/chats/${channel}/messages`,
    { token },
  );
  expect(history.messages.map((m) => m.text)).toEqual(["Meeting on Friday"]);
});
