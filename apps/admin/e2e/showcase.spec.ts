// What OctoSFA can do (issue 398, ADR-0125): a guest at `/` sees the showcase and signs in from
// it; the signed in go from `/` to their projects as before and open the showcase from the user
// menu. Changes no data.
import { expect, test } from "@playwright/test";
import { signIn } from "./api";
import { USERS } from "./env";

test("the showcase of a guest at / and of the signed in from the user menu", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: /Field merchandising/ })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Shelf recognition" }).locator(".."),
  ).toContainText("Coming soon");
  // The anchors of the header lead down the page.
  await page
    .getByRole("navigation", { name: "Sections" })
    .getByRole("link", { name: "How it works" })
    .click();
  await expect(page).toHaveURL(/#how$/);
  await expect(page.getByRole("heading", { name: /four steps/ })).toBeInViewport();

  await page.getByRole("link", { name: "Sign in" }).first().click();
  await expect(page).toHaveURL(/\/login$/);

  await signIn(page, USERS.projectAdmin);
  await page.goto("/");
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("link", { name: "What OctoSFA can do" }).click();
  await expect(page).toHaveURL(/\/features$/);
  await expect(page.getByRole("heading", { name: "Back to work" })).toBeVisible();
  await page.getByRole("link", { name: "Open the admin" }).first().click();
  await expect(page).toHaveURL(/\/projects$/);
});
