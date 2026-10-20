// Acceptance of task 2.9 (docs/scenarios/slice-2.md): the visit builder — a template of a single
// block and a per_product block with a SKU list of the project, a question dragged between blocks,
// the draft saved by itself (S2-8) and published. Runs on «Acme Audit» as Platform admin: the other
// specs work on «Acme Retail» and expect nothing published there.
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
const saved = (page: Page) =>
  expect(page.getByRole("status", { name: "Save status" })).toHaveText("All changes saved.");

/** Replaces the text of a field of the editor. */
async function fill(page: Page, label: string, value: string) {
  await editor(page).getByLabel(label, { exact: true }).fill(value);
}

async function addQuestion(page: Page, block: string, text: string, type?: string) {
  await tree(page)
    .getByRole("button", { name: `Add a question to ${block}` })
    .click();
  await fill(page, "Text", text);
  if (type) await editor(page).getByLabel("Type").selectOption({ label: type });
}

/** Questions of a block in the tree, in order. */
const questionsOf = (page: Page, block: string) =>
  tree(page)
    .getByRole("list", { name: `Questions of ${block}` })
    .getByRole("button", { name: /^Question / });

test("2.9: build a template of single and per_product blocks, drag a question, publish", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();

  // A SKU list of the project for the per_product block.
  await page.getByRole("link", { name: "Product lists of Acme Audit" }).click();
  await page.getByLabel("Key").fill("audit_list");
  await page.getByLabel("List name").fill("Audit list");
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(page.getByRole("cell", { name: "audit_list" })).toBeVisible();

  await page.goBack();
  await page.getByRole("link", { name: "Visit template of Acme Audit" }).click();
  await page.getByRole("link", { name: "Open builder" }).click();
  await expect(page.getByRole("heading", { name: "Acme Audit · Visit builder" })).toBeVisible();
  await expect(page.getByText("No templates yet.")).toBeVisible();

  await tree(page).getByRole("button", { name: "+ template" }).click();
  await fill(page, "Title", "Store visit");
  await expect(editor(page).getByLabel("Key")).toHaveValue("store_visit");
  await fill(page, "Currency", "EUR");

  await tree(page).getByRole("button", { name: "Add a block to Store visit" }).click();
  await fill(page, "Title", "Before work");
  await editor(page).getByLabel("Required").check();
  await addQuestion(page, "Before work", "Shelf photo", "Photo");
  await fill(page, "Photos at least", "1");
  await addQuestion(page, "Before work", "Display ok?");
  await expect(editor(page).getByLabel("Key")).toHaveValue("display_ok");

  await tree(page).getByRole("button", { name: "Add a block to Store visit" }).click();
  await fill(page, "Title", "Availability");
  await editor(page).getByLabel("Questions are asked").selectOption("per_product");
  await editor(page).getByLabel("SKU list").selectOption("audit_list");
  await addQuestion(page, "Availability", "On shelf?");

  // Drag «Display ok?» onto «On shelf?» in the other block.
  const handle = tree(page).getByRole("button", { name: "Drag Display ok?" });
  const target = tree(page).getByRole("button", { name: "Drag On shelf?" });
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("no boxes");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2 + 10, { steps: 5 });
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2 - 2, { steps: 15 });
  await page.mouse.up();
  await expect(questionsOf(page, "Before work")).toHaveText(["Shelf photo· Photo"]);
  await expect(questionsOf(page, "Availability")).toHaveText([
    "Display ok?· Yes / No",
    "On shelf?· Yes / No",
  ]);
  await saved(page);

  // Back after a reload: the draft kept everything (S2-8).
  await page.reload();
  await expect(questionsOf(page, "Availability")).toHaveCount(2);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const draft = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  expect(draft.templates[0].blocks[1]).toMatchObject({
    key: "availability",
    repeat: { mode: "per_product", product_list: "audit_list" },
    questions: [{ key: "display_ok" }, { key: "on_shelf" }],
  });

  // Publication of per_product blocks opens with task 2.15: the error points at the block.
  await page.getByRole("button", { name: "Publish" }).click();
  const errors = page.getByRole("table", { name: "Errors" });
  await expect(errors).toContainText("Blocks per product are not supported yet");
  await errors.getByRole("button", { name: "store_visit › availability › repeat" }).click();
  await expect(editor(page).getByLabel("Title")).toHaveValue("Availability");
  await editor(page).getByLabel("Questions are asked").selectOption("single");
  await saved(page);

  await page.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText("Published version 1. It is now the current version.")).toBeVisible();
  // Published keys are read-only from now on.
  await tree(page).getByRole("button", { name: "Question Shelf photo" }).click();
  await expect(editor(page).getByLabel("Key")).not.toBeEditable();
  await expect(editor(page).getByText("Published: the key cannot change.")).toBeVisible();
});
