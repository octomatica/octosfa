// Acceptance of task 7.10 (docs/scenarios/slice-7.md, S7-8): the theme follows the system, the
// choice in the user menu beats it and survives a reload, and a report — its grid and chart — is
// drawn in the dark theme. Runs after visits-reports.spec.ts, which fills the reports of «Acme Audit»
// and chooses its availability question. Changes nothing on the stack.
import { expect, type Page, test } from "@playwright/test";
import { openSection } from "./api";
import { PASSWORD, USERS } from "./env";

/** Background of the dark theme (#0B0D17) and of the light one. */
const DARK_BG = "rgb(11, 13, 23)";
const LIGHT_BG = "rgb(255, 255, 255)";

const isDark = (page: Page) =>
  page.evaluate(() => document.documentElement.classList.contains("dark"));
const background = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => getComputedStyle(e).backgroundColor);

test.use({ colorScheme: "dark" });

test("7.10: dark theme of the system, the choice in the user menu, a report in the dark", async ({
  page,
}, testInfo) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill(USERS.platformAdmin);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await openSection(page, "Acme Audit", "Reports");
  await page.getByRole("link", { name: "Availability (OOS)" }).click();
  const oos = page.getByRole("region", { name: "OOS by SKU, chain and region: rows" });
  await expect(oos.getByText("Cola 0.5")).toBeVisible();

  // System: the OS is dark, so is the admin, the grid and the chart with it.
  expect(await isDark(page)).toBe(true);
  expect(await background(page, "body")).toBe(DARK_BG);
  expect(await background(page, ".ag-root-wrapper")).toBe(DARK_BG);
  const chart = page.getByRole("img", { name: "OOS by week" });
  await expect(chart).toBeVisible();
  // The first category color of the dark theme (#8B8EF7) is in the chart.
  await expect(
    chart.locator('path[fill="#8B8EF7"], path[stroke="#8B8EF7"]').first(),
  ).toBeAttached();
  await page.screenshot({ path: testInfo.outputPath("report-dark.png"), fullPage: true });

  // Light in the user menu beats the system and survives a reload.
  await page.getByRole("button", { name: /^User menu/ }).click();
  // The menu has Theme and Language, both with «System».
  const theme = page.getByRole("group", { name: "Theme" });
  await expect(theme.getByRole("radio", { name: "System" })).toBeChecked();
  await theme.getByText("Light", { exact: true }).click();
  expect(await isDark(page)).toBe(false);
  expect(await background(page, ".ag-root-wrapper")).toBe(LIGHT_BG);
  await expect(
    chart.locator('path[fill="#484BF2"], path[stroke="#484BF2"]').first(),
  ).toBeAttached();
  await page.reload();
  await expect(oos.getByText("Cola 0.5")).toBeVisible();
  expect(await isDark(page)).toBe(false);
  expect(await background(page, "body")).toBe(LIGHT_BG);
  await page.screenshot({ path: testInfo.outputPath("report-light.png"), fullPage: true });

  // Back to System: dark again.
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("group", { name: "Theme" }).getByText("System", { exact: true }).click();
  expect(await isDark(page)).toBe(true);
});
