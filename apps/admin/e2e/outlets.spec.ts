// Acceptance scenarios of task 1.5 (docs/scenarios/slice-1.md): S1-3 (import of outlets) and the
// admin part of S1-4 / S1-I2 (assigning a field worker and removing the assignment on the screen);
// task 3.5 (docs/scenarios/slice-3.md): the admin part of S3-6 (an outlet created, changed and
// deactivated in the form).
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openOutlets(page: Page) {
  await signIn(page, USERS.projectAdmin);
  await page.getByRole("link", { name: "Outlets of Acme Retail" }).click();
  await expect(page.getByRole("heading", { name: "Outlets: Acme Retail" })).toBeVisible();
}

async function importFile(page: Page, name: string, content: Buffer | string) {
  await page.getByLabel("Outlet file").setInputFiles({
    name,
    mimeType: name.endsWith(".csv") ? "text/csv" : "application/octet-stream",
    buffer: typeof content === "string" ? Buffer.from(content, "utf8") : content,
  });
  await page.getByRole("button", { name: "Import" }).click();
}

test("S1-3: the template downloads and imports; a repeated import updates without duplicates; bad rows are listed", async ({
  page,
}) => {
  await openOutlets(page);
  await expect(page.getByText("No outlets yet: import a file or add an outlet.")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download template" }).click();
  const template = await readFile(await (await download).path());
  expect((await download).suggestedFilename()).toBe("outlets-template.csv");

  await importFile(page, "outlets-template.csv", template);
  await expect(page.getByRole("status")).toHaveText("Created: 2, updated: 0, unchanged: 0");
  const table = page.getByRole("table", { name: "Outlets" });
  await expect(table.getByRole("row", { name: /SHOP-001/ })).toContainText("Europe/Warsaw");
  await expect(table.getByRole("row", { name: /SHOP-002/ })).toContainText("Corner shop");

  const changed = template.toString("utf8").replace("5 Side st", "7 Side st");
  await importFile(page, "outlets.csv", changed);
  await expect(page.getByRole("status")).toHaveText("Created: 0, updated: 1, unchanged: 1");
  await expect(table.getByRole("row")).toHaveCount(3);
  await expect(table.getByRole("row", { name: /SHOP-002/ })).toContainText("7 Side st");

  await importFile(
    page,
    "more.csv",
    "external_code;name;latitude;longitude\nSHOP-003;New shop;50,45;30,52\n;No code;;\n",
  );
  await expect(page.getByRole("status")).toHaveText(
    "Created: 1, updated: 0, unchanged: 0, rows with errors: 1",
  );
  await expect(page.getByRole("table", { name: "Rows with errors" })).toContainText(
    "The outlet code is required",
  );
  await expect(table.getByRole("row", { name: /SHOP-003/ })).toContainText("Europe/Kyiv");
});

test("S1-I2: assign a field worker of the project to selected outlets and remove the assignment", async ({
  page,
}) => {
  await openOutlets(page);
  const table = page.getByRole("table", { name: "Outlets" });
  const shop1 = table.getByRole("row", { name: /SHOP-001/ });
  await expect(shop1).toContainText("—");

  // Only field workers of the project are offered.
  const options = page.getByLabel("Field worker", { exact: true }).locator("option");
  await expect(options).toHaveText(["Choose a field worker…", USERS.fieldWorker]);

  await page.getByLabel("Select SHOP-001").check();
  await page.getByLabel("Select SHOP-002").check();
  await page.getByLabel("Field worker", { exact: true }).selectOption({ label: USERS.fieldWorker });
  await page.getByRole("button", { name: "Assign field worker" }).click();
  await expect(page.getByText("Assigned to 2 outlet(s)")).toBeVisible();
  await expect(shop1).toContainText(USERS.fieldWorker);

  await page.getByLabel("Without field worker").check();
  await expect(table.getByRole("row", { name: /SHOP-001/ })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /SHOP-003/ })).toBeVisible();
  await page.getByLabel("Without field worker").uncheck();

  await page.getByLabel("Select SHOP-001").check();
  await page.getByRole("button", { name: "Unassign" }).click();
  await expect(page.getByText("Unassigned 1 outlet(s)")).toBeVisible();
  await expect(shop1).toContainText("—");
  await expect(table.getByRole("row", { name: /SHOP-002/ })).toContainText(USERS.fieldWorker);

  await page.reload();
  await expect(table.getByRole("row", { name: /SHOP-002/ })).toContainText(USERS.fieldWorker);
  await expect(table.getByRole("row", { name: /SHOP-001/ })).toContainText("—");
});

test("S3-6: an outlet created in the form, changed and deactivated; it stays in the list", async ({
  page,
}) => {
  await openOutlets(page);
  await page.getByRole("link", { name: "New outlet" }).click();
  await expect(page.getByRole("heading", { name: "New outlet: Acme Retail" })).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill("MAN-1");
  await page.getByLabel("Name", { exact: true }).fill("Manual shop");
  await page.getByLabel("Address").fill("Długa 1");
  await page.getByLabel("City").fill("Gdańsk");
  await page.getByLabel("Latitude").fill("54,3487");
  await page.getByLabel("Longitude").fill("18.6539");
  await page.getByLabel("Geofence radius, m").fill("200");
  await page.getByRole("button", { name: "+ attribute" }).click();
  await page.getByLabel("Attribute 1 name").fill("Format");
  await page.getByLabel("Attribute 1 value").fill("Super");
  await page.getByRole("button", { name: "Create outlet" }).click();

  await expect(page.getByRole("heading", { name: "Outlet: MAN-1 · Manual shop" })).toBeVisible();
  const details = page.getByLabel("Outlet details");
  await expect(details).toContainText("54.3487, 18.6539");
  await expect(details).toContainText("Europe/Warsaw");
  await expect(details).toContainText("200");
  await expect(details).toContainText("Super");
  await expect(page.getByRole("link", { name: "Open on OpenStreetMap" })).toHaveAttribute(
    "href",
    /mlat=54\.3487&mlon=18\.6539/,
  );

  // The code is unique in the project.
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Code", { exact: true }).fill("SHOP-001");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Another outlet of the project has this code")).toBeVisible();
  await page.getByLabel("Code", { exact: true }).fill("MAN-1");
  await page.getByLabel("Address").fill("Długa 5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("status")).toHaveText("Saved.");
  await expect(details).toContainText("Długa 5");

  await page.getByRole("button", { name: "Deactivate" }).click();
  await expect(page.getByRole("status")).toContainText("Deactivated");
  await expect(details).toContainText("Inactive");
  await page.reload();
  await expect(page.getByRole("button", { name: "Activate" })).toBeVisible();

  await page.getByRole("link", { name: "← Outlets" }).click();
  const table = page.getByRole("table", { name: "Outlets" });
  await expect(table.getByRole("row", { name: /MAN-1/ })).toContainText("Inactive");
});

test("an observer sees the project but not its outlets screen", async ({ page }) => {
  await signIn(page, USERS.observer);
  // One project: the home page first (S5-1), «← Projects» — the list.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "← Projects" }).click();
  await expect(page.getByRole("row", { name: /Acme Retail/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Outlets/ })).toHaveCount(0);
});
