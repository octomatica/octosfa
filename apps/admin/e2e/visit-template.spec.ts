// Acceptance of task 1.4 (docs/scenarios/slice-1.md): S1-2 — the template is published by uploading
// a JSON file; S1-P1 — the history keeps every version. Task 2.8 (docs/scenarios/slice-2.md): the
// file goes into the draft first; S2-7 — the summary of changes; S2-8 — the draft keeps edits until
// published, «Revert changes» brings back the current version.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

const slice1 = readFileSync(
  resolve(import.meta.dirname, "../../../contracts/fixtures/configs/slice1_visit.json"),
  "utf8",
);

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function openTemplate(page: Page, email: string) {
  await signIn(page, email);
  await page.getByRole("link", { name: "Visit template of Acme Retail" }).click();
  await expect(page.getByRole("heading", { name: "Acme Retail · Visit template" })).toBeVisible();
}

/** The history row of a version (the first cell is the number, "(current)" may follow). */
const versionRow = (page: Page, version: number) =>
  page
    .getByRole("table", { name: "Versions" })
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: new RegExp(`^${version}( \\(current\\))?$`) }) });

/** Uploads a file into the draft. */
async function toDraft(page: Page, text: string) {
  await page.getByLabel("Template file (JSON)").setInputFiles({
    name: "template.json",
    mimeType: "application/json",
    buffer: Buffer.from(text),
  });
  await page.getByRole("button", { name: "Upload to draft" }).click();
  await expect(
    page.getByText("The file is in the draft. Publish it to make it the current version."),
  ).toBeVisible();
}

/** Uploads a file into the draft and publishes the draft. */
async function upload(page: Page, text: string) {
  await toDraft(page, text);
  await page.getByRole("button", { name: "Publish" }).click();
}

test("S1-2: Project admin publishes the slice 1 template; a file with errors is refused", async ({
  page,
}) => {
  await openTemplate(page, USERS.projectAdmin);
  await expect(page.getByText("Nothing is published yet.")).toBeVisible();

  await upload(page, slice1);
  await expect(page.getByText("Published version 1. It is now the current version.")).toBeVisible();
  await expect(page.getByText("The first version.")).toBeVisible();
  await expect(page.getByText(/^Current version: 1, published/)).toBeVisible();

  // JSON Schema violation, then a repeated key and a condition on a question below it.
  const broken = JSON.parse(slice1);
  delete broken.templates[0].blocks[0].title;
  const schemaErrors = JSON.stringify(broken);
  await upload(page, schemaErrors);
  const errors = page.getByRole("table", { name: "Errors" });
  await expect(errors).toContainText("slice1_visit › before › title");
  await expect(errors).toContainText("templates.0.blocks.0.title");

  const invalid = JSON.parse(slice1);
  invalid.templates[0].blocks[1].questions[0].visible_if = { q: "price_tags_ok", op: "answered" };
  invalid.templates[0].blocks[3].questions[0].key = "shelf_photo_before";
  await upload(page, JSON.stringify(invalid));
  await expect(errors).toContainText(
    '"price_tags_ok" is not above this condition: a condition reads only earlier questions',
  );
  await expect(errors).toContainText('Key "shelf_photo_before" is already used');
  await expect(
    page.getByText("The draft was not published; the current version is unchanged."),
  ).toBeVisible();

  await page.reload();
  await expect(page.getByText(/^Current version: 1, published/)).toBeVisible();
  await expect(versionRow(page, 1)).toHaveCount(1);
  await expect(versionRow(page, 2)).toHaveCount(0);
});

test("S1-P1: a new file makes version 2; version 1 stays as it was and downloads", async ({
  page,
}) => {
  await openTemplate(page, USERS.projectAdmin);
  const next = JSON.parse(slice1);
  next.templates[0].title = "Slice 1 visit, v2";
  await upload(page, JSON.stringify(next));
  await expect(page.getByText(/^Current version: 2, published/)).toBeVisible();
  await expect(page.getByText("1 template changed.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Changes" })).toContainText(
    "Template “Slice 1 visit, v2” changed: title",
  );

  const changed = JSON.parse(slice1);
  changed.templates[0].blocks[1].questions[0].type = "photo";
  await upload(page, JSON.stringify(changed));
  await expect(page.getByRole("table", { name: "Errors" })).toContainText(
    'Key "display_ok" was a boolean question in version 1',
  );

  const download = page.waitForEvent("download");
  await versionRow(page, 1).getByRole("button", { name: "Download JSON" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("visit-template-v1.json");
  const exported = JSON.parse(readFileSync(await file.path(), "utf8"));
  expect(exported.config_version).toBe(1);
  expect(exported.templates[0].title).toBe("Slice 1 visit");
});

test("S2-8: the draft keeps edits over a reload; Revert changes brings back version 2", async ({
  page,
}) => {
  await openTemplate(page, USERS.projectAdmin);
  // The refused file of S1-P1 stayed in the draft: start from the current version.
  await page.getByRole("button", { name: "Revert changes" }).click();
  await expect(page.getByText("The draft is the current version again.")).toBeVisible();

  const edited = JSON.parse(slice1);
  edited.templates[0].title = "Slice 1 visit, v2";
  edited.templates[0].blocks[1].questions.push({ key: "fridge_ok", type: "boolean", label: "F" });
  await toDraft(page, JSON.stringify(edited));

  // Back after closing the browser: the edits are in the draft, version 2 is still current.
  await page.reload();
  await expect(page.getByText(/^Draft saved /)).toBeVisible();
  await expect(page.getByText(/^Current version: 2, published/)).toBeVisible();
  const draft = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download draft" }).click();
  const saved = JSON.parse(readFileSync(await (await draft).path(), "utf8"));
  expect(saved.templates[0].blocks[1].questions).toHaveLength(3);

  await page.getByRole("button", { name: "Revert changes" }).click();
  await expect(page.getByText("The draft is the current version again.")).toBeVisible();
  const reverted = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download draft" }).click();
  const back = JSON.parse(readFileSync(await (await reverted).path(), "utf8"));
  expect(back.config_version).toBe(2);
  expect(back.templates[0].blocks[1].questions).toHaveLength(2);
  await expect(versionRow(page, 3)).toHaveCount(0);
});

test("an observer gets no visit template (ADR-0074)", async ({ page }) => {
  await signIn(page, USERS.observer);
  // One project: the home page first (S5-1), «← Projects» — the list.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "← Projects" }).click();
  await expect(page.getByRole("row", { name: /Acme Retail/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Visit template of/ })).toHaveCount(0);
});
