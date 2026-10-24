// Acceptance of task M.8 (docs/scenarios/messenger.md, C-1, C-3, C-5): the Project admin and a
// supervisor write to each other in «Chats»; the answer arrives over the WebSocket without a
// reload, the read mark follows, a file reaches the other side, «Announcements» is read only for
// the supervisor. Task M.12 (C-8): the term of the planogram is moved into the past in the table,
// the worker of the stack (retention every minute, global-setup.ts) deletes the file, the message
// keeps its text. Runs on its own client «Kappa» so the other specifications see no new members.
import { type Browser, expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { ADMIN_API, adminLogin, call, projectMenu, signIn } from "./api";
import { PASSWORD, USERS } from "./env";

interface Kappa {
  project: string;
  passwords: Record<string, string>;
}

const PA = "kappa-pa@e2e.test";
const SUP = "kappa-sup@e2e.test";

/** Client «Kappa», project «Kappa Chats» with the messenger on: a Project admin, a supervisor, a worker. */
async function seed(): Promise<Kappa> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Kappa" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Kappa Chats", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  const addUser = async (email: string, name: string, role: string, supervisorId?: string) => {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      {
        method: "POST",
        token,
        body: JSON.stringify({ email, name, role, supervisor_id: supervisorId ?? null }),
      },
    );
    passwords[email] = created.password ?? "";
    return created.user.id;
  };
  await addUser(PA, "Kira Office", "project_admin");
  const sup = await addUser(SUP, "Sam Lead", "supervisor");
  await addUser("kappa-field@e2e.test", "Fay Field", "field_worker", sup);
  await call(`${ADMIN_API}/projects/${project}/settings`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ messenger_enabled: true }),
  });
  return { project, passwords };
}

/** A statement as the schema owner: the clock of retention is moved in the table. */
async function owner(text: string, params: unknown[]): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    await client.query(text, params);
  } finally {
    await client.end();
  }
}

async function signedIn(browser: Browser, email: string, password: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, password);
  return page;
}

test("C-1, C-3, C-5, C-8: two people write in «Chats», the answer comes live, Announcements is read only", async ({
  browser,
}) => {
  // The worker's retention runs every minute: C-8 waits up to two and a half.
  test.setTimeout(240_000);
  const { project, passwords } = await seed();
  const office = await signedIn(browser, PA, passwords[PA] ?? "");
  await office.goto(`/projects/${project}/visits`);
  await projectMenu(office)
    .getByRole("link", { name: /^Chats/ })
    .click();
  const officeList = office.getByRole("region", { name: "Chats" });
  await expect(officeList.getByRole("button", { name: /Announcements/ })).toBeVisible();
  // The team chat of the supervisor is theirs and their reports': the office is not in it.
  await expect(officeList.getByRole("button", { name: /Team of Sam Lead/ })).toHaveCount(0);

  // The office starts a direct chat with the supervisor.
  await office.getByRole("button", { name: "New chat" }).click();
  await office.getByRole("button", { name: "Chat with Sam Lead" }).click();
  await office.getByRole("textbox", { name: "Message" }).fill("Hello from the office");
  await office.getByRole("textbox", { name: "Message" }).press("Enter");
  const officeLog = office.getByRole("log", { name: "Messages" });
  await expect(
    officeLog.getByRole("article", { name: "You: Hello from the office" }),
  ).toContainText("Delivered");

  // The supervisor sees the unread message in the menu and answers it.
  const lead = await signedIn(browser, SUP, passwords[SUP] ?? "");
  await lead.goto(`/projects/${project}/visits`);
  await projectMenu(lead)
    .getByRole("link", { name: /^Chats\s*1 unread$/ })
    .click();
  const leadList = lead.getByRole("region", { name: "Chats" });
  await expect(leadList.getByRole("button", { name: /My team/ })).toBeVisible();
  await leadList.getByRole("button", { name: /Kira Office/ }).click();
  const leadLog = lead.getByRole("log", { name: "Messages" });
  const hello = leadLog.getByRole("article", { name: "Kira Office: Hello from the office" });
  await expect(hello).toBeVisible();
  await hello.hover();
  await lead.getByRole("button", { name: "Reply" }).click();
  await lead.getByRole("textbox", { name: "Message" }).fill("On it");
  await lead.getByRole("button", { name: "Send" }).click();
  await expect(leadLog.getByRole("article", { name: "You: On it" })).toContainText(
    "Hello from the office",
  );

  // The office gets the answer over the WebSocket, no reload; its own message is read now.
  await expect(officeLog.getByRole("article", { name: "Sam Lead: On it" })).toBeVisible();
  await expect(
    officeLog.getByRole("article", { name: "You: Hello from the office" }),
  ).toContainText("Read");

  // A file goes through the API to the bucket before the message; the other side downloads it.
  await office.locator('input[type="file"]').setInputFiles({
    name: "plan.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("code;qty\nS1;5\n"),
  });
  await office.getByRole("textbox", { name: "Message" }).fill("Plan attached");
  await office.getByRole("button", { name: "Send" }).click();
  await expect(officeLog.getByRole("article", { name: "You: Plan attached" })).toContainText(
    "plan.csv",
  );
  const withFile = leadLog.getByRole("article", { name: "Kira Office: Plan attached" });
  const download = withFile.getByRole("link", { name: "Download plan.csv" });
  // The link is signed by the API for the bucket (here MinIO inside the test network).
  await expect(download).toHaveAttribute("href", /\.csv\?.*X-Amz-Signature=/);

  // «Announcements»: the office writes, the supervisor only reads.
  await officeList.getByRole("button", { name: /Announcements/ }).click();
  // C-3: the planogram goes as a PDF.
  await office.locator('input[type="file"]').setInputFiles({
    name: "planogram.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF\n"),
  });
  await office.getByRole("textbox", { name: "Message" }).fill("New planogram from Monday");
  await office.getByRole("textbox", { name: "Message" }).press("Enter");
  await expect(
    office.getByRole("article", { name: "You: New planogram from Monday" }),
  ).toContainText("Read by 0 of 2");
  await lead
    .getByRole("region", { name: "Chats" })
    .getByRole("button", { name: /Announcements/ })
    .click();
  const planogram = lead.getByRole("article", { name: "Kira Office: New planogram from Monday" });
  await expect(planogram).toBeVisible();
  await expect(planogram.getByRole("link", { name: "Download planogram.pdf" })).toBeVisible();
  await expect(lead.getByText("Only the Project admin writes in Announcements.")).toBeVisible();
  await expect(lead.getByRole("textbox", { name: "Message" })).toHaveCount(0);
  await expect(
    office.getByRole("article", { name: "You: New planogram from Monday" }),
  ).toContainText("Read by 1 of 2");

  // C-8: the file of the planogram is past its term; the worker deletes it within a minute or
  // two, the message keeps its text and says the file was removed.
  await owner(
    // The earliest term the table takes (`chat_attachment_expires`: after the upload).
    `UPDATE chat_attachment SET expires_at = created_at + interval '1 millisecond'
      WHERE project_id = $1 AND file_name = 'planogram.pdf'`,
    [project],
  );
  const expired = office.getByRole("article", { name: "You: New planogram from Monday" });
  await expect(async () => {
    await office.reload();
    await expect(expired.getByText("Removed after the storage period")).toBeVisible({
      timeout: 2_000,
    });
  }).toPass({ timeout: 150_000, intervals: [3_000] });
  await expect(expired.getByRole("link", { name: "Download planogram.pdf" })).toHaveCount(0);
});
