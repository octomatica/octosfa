// Acceptance of task 7.7 (docs/scenarios/slice-7.md, S7-7; ADR-0069 п. 12–15): Platform admin adds
// a release and marks it the minimum after the confirmation with the devices in use it affects;
// Project admin reads the same section with the warning of their project. The minimum is low
// (0.0.5): the phones of the other specifications (0.1.0 and newer) stay above it, and it is taken
// off at the end, so their sync is not refused with 426.
import { expect, type Page, test } from "@playwright/test";
import { API_URL, PASSWORD, USERS } from "./env";

const ADMIN_API = `${API_URL}/api/admin/v1`;
const MOBILE_API = `${API_URL}/api/mobile/v1`;
const VERSION = "0.0.5";
/** A phone of «Acme Retail» with an app older than the new minimum. */
const DEVICE = {
  device_id: "e2e-versions-device",
  model: "Pixel 8",
  os_version: "Android 15",
  app_version: "0.0.1+1",
};

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function call<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init.headers },
  });
  expect(res.ok, `${init.method} ${url}: ${res.status}`).toBe(true);
  return (await res.json()) as T;
}

/** Takes the minimum off the release `VERSION` through the API, whatever the test reached. */
async function dropMinimum() {
  const { access_token } = await call<{ access_token: string }>(`${ADMIN_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.platformAdmin, password: PASSWORD }),
  });
  const auth = { authorization: `Bearer ${access_token}` };
  const list = await call<{ releases: { id: string; version: string; min_supported: boolean }[] }>(
    `${ADMIN_API}/app-releases`,
    { method: "GET", headers: auth },
  );
  for (const r of list.releases.filter((r) => r.min_supported)) {
    await call(`${ADMIN_API}/app-releases/${r.id}`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ min_supported: false }),
    });
  }
}

test.afterAll(dropMinimum);

test("S7-7: Platform admin adds a release and marks it the minimum; Project admin reads it", async ({
  page,
}) => {
  await call(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: USERS.fieldWorker,
      password: PASSWORD,
      device: DEVICE,
    }),
  });

  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "App versions" }).click();
  await expect(page.getByRole("heading", { name: "App versions" })).toBeVisible();

  await page.getByRole("button", { name: "Add release" }).click();
  const form = page.getByRole("form", { name: "New release" });
  await form.getByLabel("Version").fill(VERSION);
  await form.getByLabel("Build").fill("5");
  await form.getByLabel("Status").selectOption("released");
  await form.getByLabel("Release date").fill("2026-10-22");
  await form.getByLabel("Release notes (Markdown)").fill("First release\n\n- Offline visits");
  await form.getByRole("button", { name: "Add release" }).click();
  await expect(form).toBeHidden();

  const table = page.getByRole("table", { name: "Releases" });
  const row = table.getByRole("row", { name: new RegExp(`${VERSION} build 5`) });
  await expect(row).toContainText("Latest");
  await expect(row).toContainText("First release");
  await expect(row).not.toContainText("Minimum supported");

  await page.getByRole("button", { name: `Edit ${VERSION}` }).click();
  const edit = page.getByRole("form", { name: `Release ${VERSION}` });
  await edit.getByLabel("Minimum supported").check();
  await edit.getByRole("button", { name: "Save" }).click();
  const confirm = edit.getByRole("group", { name: "Confirm the minimum" });
  await expect(confirm).toContainText(`1 device in use is older than ${VERSION}.`);
  await confirm.getByRole("button", { name: `Yes, make ${VERSION} the minimum` }).click();
  await expect(edit).toBeHidden();
  await expect(row).toContainText("Minimum supported");

  const warning = page.getByRole("region", { name: "Devices below the minimum" });
  await expect(warning).toContainText("Acme Retail (Acme): 1 device needs an update");

  // Every mobile response, a refused sign-in too, tells the new minimum and the latest version.
  const res = await fetch(`${MOBILE_API}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: USERS.fieldWorker, password: "wrong", device: DEVICE }),
  });
  expect(res.headers.get("x-min-app-version")).toBe(VERSION);
  expect(res.headers.get("x-latest-app-version")).toBe(VERSION);

  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, USERS.projectAdmin);
  await page.getByRole("link", { name: "App versions" }).click();
  await expect(table.getByRole("row", { name: new RegExp(`${VERSION} build 5`) })).toContainText(
    "Minimum supported",
  );
  await expect(page.getByRole("button", { name: "Add release" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: `Edit ${VERSION}` })).toHaveCount(0);
  await expect(warning).toContainText("Acme Retail: 1 device needs an update");
  await warning.getByRole("link", { name: "Users and their devices" }).click();
  await expect(page.getByRole("heading", { name: "Users: Acme Retail" })).toBeVisible();
});
