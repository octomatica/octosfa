// Acceptance scenarios of task 2.5 (docs/scenarios/slice-2.md): the admin part of S2-2 (SKU and a
// matrix by file), S2-I1 (rows of a matrix file with errors) and S2-3 (the assortment of an outlet
// on its card). Runs after outlets.spec.ts: the outlets SHOP-001 (Chain A, Retail), SHOP-002 and
// SHOP-003 of «Acme Retail» come from there.
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

async function importFile(page: Page, label: string, name: string, content: Buffer | string) {
  await page.getByLabel(label).setInputFiles({
    name,
    mimeType: "text/csv",
    buffer: typeof content === "string" ? Buffer.from(content, "utf8") : content,
  });
  await page.getByRole("button", { name: "Import" }).click();
}

/** Rules of the matrix: header row 1, rows 4–6 have errors (S2-I1). */
const MATRIX_FILE = [
  "outlet_code,product_code,chain,channel,Size",
  ",SKU-001,Chain A,Retail,",
  "SHOP-002,SKU-002,,,",
  ",SKU-404,Chain A,,",
  "SHOP-404,SKU-001,,,",
  ",SKU-002,,Retail,XL",
].join("\n");

test("S2-2, S2-I1, S2-3: SKU by template, a matrix by file with bad rows, the assortment of an outlet", async ({
  page,
}) => {
  await signIn(page, USERS.projectAdmin);
  await page.getByRole("link", { name: "Products of Acme Retail" }).click();
  await expect(page.getByRole("heading", { name: "Products: Acme Retail" })).toBeVisible();
  await expect(page.getByText("No products yet: import a file.")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download template" }).click();
  expect((await download).suggestedFilename()).toBe("products-template.csv");
  await importFile(
    page,
    "Product file",
    "products.csv",
    await readFile(await (await download).path()),
  );
  await expect(page.getByRole("status")).toHaveText("Created: 2, updated: 0, unchanged: 0");
  const products = page.getByRole("table", { name: "Products" });
  await expect(products.getByRole("row", { name: /SKU-001/ })).toContainText("volume: 0.5 l");
  await page.getByLabel("Brand").selectOption("Crunch");
  await expect(products.getByRole("row", { name: /SKU-001/ })).toHaveCount(0);
  await expect(products.getByRole("row", { name: /SKU-002/ })).toContainText("Snacks");

  await page.getByRole("link", { name: "← Projects" }).click();
  await page.getByRole("link", { name: "Product lists of Acme Retail" }).click();
  await expect(page.getByText("No lists yet: create one.")).toBeVisible();
  await page.getByLabel("Key").fill("main_matrix");
  await page.getByLabel("List name").fill("Main matrix");
  await page.getByLabel("Kind").selectOption({ label: "Assortment matrix" });
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(page.getByText("No rules yet: import a file.")).toBeVisible();

  // The key is taken: refused at the key field.
  await page.getByLabel("Key").fill("main_matrix");
  await page.getByLabel("List name").fill("Again");
  await page.getByRole("button", { name: "Create list" }).click();
  await expect(page.getByText("The project already has a list with this key")).toBeVisible();

  await importFile(page, "List file", "matrix.csv", MATRIX_FILE);
  await expect(page.getByRole("status")).toHaveText(
    "Rules: 2, outlet × SKU added: 2, removed: 0, rows with errors: 3",
  );
  const errors = page.getByRole("table", { name: "Rows with errors" });
  await expect(errors.getByRole("row", { name: /No SKU with this code/ })).toContainText("4");
  await expect(errors.getByRole("row", { name: /No outlet with this code/ })).toContainText("5");
  await expect(errors.getByRole("row", { name: /Not an outlet attribute/ })).toContainText("6");
  const rules = page.getByRole("table", { name: "Matrix rules" });
  await expect(rules.getByRole("row", { name: /chain = Chain A, channel = Retail/ })).toContainText(
    "SKU-001",
  );
  await expect(rules.getByRole("row", { name: /SHOP-002/ })).toContainText("SKU-002");
  await expect(page.getByRole("row", { name: /main_matrix/ })).toContainText("2 rule(s)");

  await page.getByRole("link", { name: "← Projects" }).click();
  await page.getByRole("link", { name: "Outlets of Acme Retail" }).click();
  await page.getByRole("link", { name: "SHOP-001" }).click();
  await expect(
    page.getByRole("heading", { name: "Outlet: SHOP-001 · Hypermarket Centre" }),
  ).toBeVisible();
  const assortment = page.getByRole("table", { name: "Assortment main_matrix" });
  await expect(assortment.getByRole("row")).toHaveCount(2);
  await expect(assortment.getByRole("row", { name: /SKU-001/ })).toContainText("Cola 0.5 l");
});
