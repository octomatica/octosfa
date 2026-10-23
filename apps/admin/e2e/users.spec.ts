// Acceptance of task 4.4 (docs/scenarios/slice-4.md): the admin part of S4-2 (a field worker with a
// supervisor, the password shown once signs in to the app; an import with a row error and the file
// of passwords) and S4-5 (reset password ends the phone's session, a revoked device). Runs on «Acme
// Audit» as Platform admin: its only member before is the supervisor, so the field workers of
// «Acme Retail» that the other specifications count stay as they are.
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { openSection } from "./api";
import { API_URL, PASSWORD, USERS } from "./env";

const MOBILE_API = `${API_URL}/api/mobile/v1`;
const DEVICE = {
  device_id: "e2e-users-device",
  model: "Pixel 8",
  os_version: "Android 15",
  app_version: "0.4.0",
};

/** Status of `POST` to the mobile API and its body. */
async function post(path: string, body: object): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${MOBILE_API}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

const mobileSignIn = (email: string, password: string) =>
  post("/auth/login", { email, password, device: DEVICE });

async function openUsers(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(USERS.platformAdmin);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await openSection(page, "Acme Audit", "Users");
  await expect(page.getByRole("heading", { name: "Users: Acme Audit" })).toBeVisible();
}

/** The password of the open one-time dialog; closes it with «Done». */
async function takePassword(page: Page, title: string): Promise<string> {
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  const password = await dialog.getByLabel("Password").inputValue();
  expect(password).toMatch(/^[A-Za-z0-9]{12}$/);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toBeHidden();
  return password;
}

test("S4-2, S4-5: a field worker with a supervisor signs in with the shown password; reset ends the session; the phone is revoked", async ({
  page,
}) => {
  await openUsers(page);
  const table = page.getByRole("table", { name: "Users" });
  await expect(table.getByRole("row", { name: new RegExp(USERS.supervisor) })).toContainText(
    "Supervisor",
  );

  const form = page.getByRole("form", { name: "New user" });
  await form.getByLabel("Email").fill("eva.worker@e2e.test");
  await form.getByLabel("Name").fill("Eva Worker");
  await form.getByLabel("Role").selectOption({ label: "Field worker" });
  // The seeded supervisor is named by its email.
  await form.getByLabel("Supervisor").selectOption({
    label: `${USERS.supervisor} (${USERS.supervisor})`,
  });
  await form.getByRole("button", { name: "Add user" }).click();
  const first = await takePassword(page, "Password of Eva Worker");

  const row = table.getByRole("row", { name: /Eva Worker/ });
  await expect(row).toContainText("Field worker");
  await expect(row).toContainText(USERS.supervisor);
  await expect(row).toContainText("Active");

  // The password signs in to the app; the phone shows up on the card.
  const signedIn = await mobileSignIn("eva.worker@e2e.test", first);
  expect(signedIn.status).toBe(200);
  const { refresh_token } = signedIn.body as { refresh_token: string };
  await row.getByRole("link", { name: "Eva Worker" }).click();
  await expect(page.getByRole("heading", { name: "Eva Worker" })).toBeVisible();
  const devices = page.getByRole("table", { name: "Devices" });
  await expect(devices.getByRole("row", { name: /Pixel 8/ })).toContainText("Android 15");

  await page.getByRole("button", { name: "Reset password" }).click();
  await page.getByRole("button", { name: "Yes, reset password" }).click();
  const second = await takePassword(page, "New password of Eva Worker");
  expect(second).not.toBe(first);
  // The old session ends; the old password no longer works, the new one does.
  expect((await post("/auth/refresh", { refresh_token })).status).toBe(401);
  expect((await mobileSignIn("eva.worker@e2e.test", first)).status).toBe(401);
  expect((await mobileSignIn("eva.worker@e2e.test", second)).status).toBe(200);

  await devices.getByRole("button", { name: "Revoke" }).click();
  await devices.getByRole("button", { name: "Revoke Pixel 8" }).click();
  await expect(devices.getByRole("row", { name: /Pixel 8/ })).toContainText("Revoked");
});

test("S4-2: an import creates the good rows, lists the bad one and saves the passwords at once", async ({
  page,
}) => {
  await openUsers(page);
  const file = [
    "email,name,role,supervisor_email,phone",
    `ivan.import@e2e.test,Ivan Import,Полевой сотрудник,${USERS.supervisor},+48 600 000 000`,
    "olga.import@e2e.test,Olga Import,observer,,",
    "bad.import@e2e.test,Bad Import,field_worker,nobody@e2e.test,",
  ].join("\n");
  const download = page.waitForEvent("download");
  await page.getByLabel("User file").setInputFiles({
    name: "team.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(file, "utf8"),
  });
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Created: 2, existing accounts added: 0, updated: 0, unchanged: 0, rows with errors: 1",
  );
  const errors = page.getByRole("table", { name: "Rows with errors" });
  await expect(errors.getByRole("row", { name: /^4 / })).toContainText(
    "Not a supervisor of this project or of this file",
  );

  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^user-passwords-.*\.csv$/);
  const lines = (await readFile(await saved.path(), "utf8")).replace(/^﻿/, "").split("\r\n");
  expect(lines[0]).toBe("row,email,name,password");
  const ivan = lines.find((l) => l.includes("ivan.import@e2e.test"))?.split(",");
  expect(ivan?.slice(0, 3)).toEqual(["2", "ivan.import@e2e.test", "Ivan Import"]);
  await expect(page.getByRole("region", { name: "Passwords of the import" })).toContainText(
    "Passwords of 2 new users",
  );

  // The password from the file signs in to the app.
  expect((await mobileSignIn("ivan.import@e2e.test", ivan?.[3] ?? "")).status).toBe(200);
  const table = page.getByRole("table", { name: "Users" });
  await expect(table.getByRole("row", { name: /Ivan Import/ })).toContainText(USERS.supervisor);
  await expect(table.getByRole("row", { name: /Olga Import/ })).toContainText("Observer");
  await expect(table.getByRole("row", { name: /Bad Import/ })).toHaveCount(0);
});
