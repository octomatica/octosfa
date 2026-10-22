// Acceptance scenarios of task 0.7 (docs/scenarios/slice-0.md): S0-1 locally, S0-W1…S0-W4.
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("S0-1, S0-W1: Platform admin creates client «Demo» and project «Demo Merch»; both survive a reload", async ({
  page,
}) => {
  await signIn(page, USERS.platformAdmin);
  await expect(page).toHaveURL(/\/tenants$/);
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme" })).toBeVisible();

  await page.getByLabel("Client name").fill("Demo");
  await page.getByRole("button", { name: "Create client" }).click();
  await page.getByRole("link", { name: "Demo", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Demo" })).toBeVisible();

  await page.getByLabel("Project name").fill("Demo Merch");
  await page.getByLabel("Time zone").fill("Europe/Warsaw");
  await page.getByRole("button", { name: "Create project" }).click();
  const row = page.getByRole("row", { name: /Demo Merch/ });
  await expect(row).toContainText("draft");
  await expect(row).toContainText("Europe/Warsaw");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Demo" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Demo Merch/ })).toBeVisible();
  await page.goto("/tenants");
  await expect(page.getByRole("link", { name: "Demo", exact: true })).toBeVisible();
});

test("S0-W1: a taken client name is refused at the field", async ({ page }) => {
  await signIn(page, USERS.platformAdmin);
  await page.getByLabel("Client name").fill("acme");
  await page.getByRole("button", { name: "Create client" }).click();
  await expect(page.getByText("A client with this name already exists")).toBeVisible();
});

test("S0-W1: a wrong password shows an error and stays on the sign-in screen", async ({ page }) => {
  await signIn(page, USERS.platformAdmin, "not-the-password");
  await expect(page.getByRole("alert")).toHaveText("Invalid email or password");
  await expect(page).toHaveURL(/\/login$/);
});

test("S0-W2: the session survives a reload; the tokens stay out of page storage; sign-out ends it", async ({
  page,
}) => {
  await signIn(page, USERS.platformAdmin);
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Clients" })).toBeVisible();
  await expect(page).toHaveURL(/\/tenants$/);

  // ADR-0002: access only in memory, refresh only in an httpOnly cookie.
  const stored = await page.evaluate(() => ({
    local: JSON.stringify(localStorage),
    session: JSON.stringify(sessionStorage),
    cookie: document.cookie,
  }));
  expect(stored).toEqual({ local: "{}", session: "{}", cookie: "" });
  const refresh = (await page.context().cookies()).find((c) => c.name === "sfa_admin_refresh");
  expect(refresh).toMatchObject({ httpOnly: true, secure: true, sameSite: "Strict" });

  await page.getByRole("button", { name: /^User menu/ }).click();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.goto("/tenants");
  await expect(page).toHaveURL(/\/login$/);
});

for (const [role, email, own, other, landing] of [
  ["Project admin", USERS.projectAdmin, "Acme Retail", "Acme Audit", /\/projects$/],
  // An observer of one project lands on its home page (S5-1).
  ["Observer", USERS.observer, "Acme Retail", "Acme Audit", /\/projects\/[0-9a-f-]{36}$/],
  ["Supervisor", USERS.supervisor, "Acme Audit", "Acme Retail", /\/projects$/],
] as const) {
  test(`S0-W3: ${role} sees only own projects and no create buttons`, async ({ page }) => {
    await signIn(page, email);
    await expect(page).toHaveURL(landing);
    await page.goto("/projects");
    const row = page.getByRole("row", { name: new RegExp(own) });
    await expect(row).toContainText(role);
    await expect(page.getByText(other)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Create/ })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Clients" })).toHaveCount(0);

    // A client page by address: sent back to the first screen.
    await page.goto("/tenants");
    await expect(page).toHaveURL(landing);
  });
}

test("S0-W4: a field worker cannot sign in and is told why", async ({ page }) => {
  await signIn(page, USERS.fieldWorker);
  await expect(page.getByRole("alert")).toHaveText(
    "This account cannot sign in to the admin app. Field staff use the OctoSFA mobile app.",
  );
  await expect(page).toHaveURL(/\/login$/);
  expect(
    (await page.context().cookies()).find((c) => c.name === "sfa_admin_refresh"),
  ).toBeUndefined();
});
