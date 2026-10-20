// Acceptance of task 2.10 (docs/scenarios/slice-2.md): conditions in the visit builder by an
// answer and by an outlet attribute, and the preview showing and hiding by them (S2-4 as the
// preview runs it). Runs on «Acme Audit» as Platform admin after visit-builder.spec.ts (the draft
// it published); the other specs work on «Acme Retail».
import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const tree = (page: Page) => page.getByRole("navigation", { name: "Structure" });
const editor = (page: Page) => page.getByRole("region", { name: "Editor" });
const phone = (page: Page) => page.getByRole("region", { name: "Phone" });
const showIf = (page: Page) => editor(page).getByRole("region", { name: "Show if…" });
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Save status" })).toHaveText("All changes saved.");

test("S2-4 in the builder: a block by the outlet format, a question by an answer; the preview follows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();

  // Test outlets of the project: the extra column becomes the attribute «format».
  await page.getByRole("link", { name: "Outlets of Acme Audit" }).click();
  await page.getByLabel("Outlet file").setInputFiles({
    name: "audit-outlets.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "external_code;name;format\nAUD-1;Super shop;super\nAUD-2;Hyper shop;hyper\n",
      "utf8",
    ),
  });
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByRole("status")).toHaveText("Created: 2, updated: 0, unchanged: 0");

  await page.goBack();
  await page.getByRole("link", { name: "Visit template of Acme Audit" }).click();
  await page.getByRole("link", { name: "Open builder" }).click();
  await expect(tree(page).getByRole("button", { name: "Template Store visit" })).toBeVisible();

  // Block «Promo»: only at hyper outlets.
  await tree(page).getByRole("button", { name: "Add a block to Store visit" }).click();
  await editor(page).getByLabel("Title", { exact: true }).fill("Promo");
  await showIf(page).getByRole("button", { name: "+ condition" }).click();
  // The first source is the photo above, whose only operators are «is answered» and the like.
  await showIf(page).getByLabel("Source").selectOption({ label: "format" });
  await showIf(page).getByLabel("Operator").selectOption({ label: "=" });
  await showIf(page).getByLabel("Value", { exact: true }).fill("hyper");
  await expect(showIf(page).getByLabel("In words")).toHaveText("Show if format = hyper");

  // «Promo period» only when «Promo present?» is answered Yes.
  await tree(page).getByRole("button", { name: "Add a question to Promo" }).click();
  await editor(page).getByLabel("Text", { exact: true }).fill("Promo present?");
  await tree(page).getByRole("button", { name: "Add a question to Promo" }).click();
  await editor(page).getByLabel("Text", { exact: true }).fill("Promo period");
  await editor(page).getByLabel("Type").selectOption({ label: "Date range" });
  await showIf(page).getByRole("button", { name: "+ condition" }).click();
  const source = showIf(page).getByLabel("Source");
  // Only questions above: the ones of this block and of the blocks before it.
  await expect(source.locator("option", { hasText: "Promo period" })).toHaveCount(0);
  await source.selectOption({ label: "Promo present?" });
  await showIf(page).getByLabel("Operator").selectOption({ label: "=" });
  await showIf(page).getByLabel("Value", { exact: true }).selectOption({ label: "Yes" });
  await expect(showIf(page).getByLabel("In words")).toHaveText("Show if Promo present? = Yes");
  await saved(page);

  // The preview: a super outlet has no «Promo»; at a hyper one the period follows the answer.
  const preview = page.getByRole("complementary", { name: "Preview" });
  const promo = phone(page).getByRole("region", { name: "Preview block Promo" });
  const period = phone(page).getByRole("group", { name: "Question Promo period" });
  await preview.getByLabel("Test outlet").selectOption({ label: "AUD-1 · Super shop" });
  await expect(preview.getByText("Attributes: format: super")).toBeVisible();
  await expect(
    phone(page).getByRole("region", { name: "Preview block Before work" }),
  ).toBeVisible();
  await expect(promo).toHaveCount(0);
  await preview.getByLabel("Test outlet").selectOption({ label: "AUD-2 · Hyper shop" });
  await expect(promo).toBeVisible();
  await expect(period).toHaveCount(0);
  const present = promo.getByRole("radiogroup", { name: "Promo present?" });
  await present.getByRole("radio", { name: "Yes" }).check();
  await expect(period).toBeVisible();
  await present.getByRole("radio", { name: "No" }).check();
  await expect(period).toHaveCount(0);

  // The conditions are in the draft; the preview saved nothing of its own.
  await page.reload();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const draft = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  expect(draft.templates[0].blocks[2]).toMatchObject({
    key: "promo",
    visible_if: { attr: "format", op: "eq", value: "hyper" },
    questions: [
      { key: "promo_present", type: "boolean" },
      {
        key: "promo_period",
        type: "daterange",
        visible_if: { q: "promo_present", op: "eq", value: true },
      },
    ],
  });
  expect(JSON.stringify(draft)).not.toContain("preview");
});
