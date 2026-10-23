// Acceptance of tasks 7.11 and 7.12 in task 7.16 (docs/scenarios/slice-7.md, S7-9, ADR-0084): «Help»
// in the top bar; «?» in the header opens the article of the current screen in a side panel, the
// screen stays; the help page has the tree of the user's sections, the search finds an article by a
// word of its text, the FAQ is an item of the tree; the observer sees no article of the Project
// admin. The articles are the ones of docs/help/ in the build. Changes no data.
import { expect, type Page, test } from "@playwright/test";
import { adminLogin, signIn } from "./api";
import { PASSWORD, USERS } from "./env";

const tree = (page: Page) => page.getByRole("navigation", { name: "Help sections" });

test("S7-9: «?» of the screen, the tree, the search and the FAQ of the Project admin", async ({
  page,
}) => {
  const pa = await adminLogin(USERS.projectAdmin, PASSWORD);
  const retail = pa.user.memberships[0]?.project_id ?? "";
  await signIn(page, USERS.projectAdmin);
  await page.goto(`/projects/${retail}/visits`);
  await expect(page.getByRole("heading", { name: "Visits" })).toBeVisible();

  // «?» opens the article of «Visits» beside the screen; Escape closes it, the screen stays.
  await page.getByRole("button", { name: "Help for this screen" }).click();
  const panel = page.getByRole("complementary", { name: "Help for this screen" });
  await expect(panel.getByRole("heading", { name: "Visits and the visit card" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Visits", level: 1 })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toHaveCount(0);
  await page.getByRole("button", { name: "Help for this screen" }).click();
  await panel.getByRole("link", { name: "Open in Help" }).click();
  await expect(page).toHaveURL(/\/help\?article=/);
  await expect(page.getByRole("article", { name: "Visits and the visit card" })).toBeVisible();

  // The tree: the Project admin's section and the FAQ, no section of other roles.
  await expect(tree(page).getByRole("heading", { name: "Project admin" })).toBeVisible();
  await expect(tree(page).getByRole("heading", { name: "Client observer" })).toHaveCount(0);
  await expect(tree(page).getByRole("heading", { name: "Platform admin" })).toHaveCount(0);
  await tree(page).getByRole("link", { name: "FAQ" }).click();
  await expect(page.getByRole("article", { name: "Frequently asked questions" })).toBeVisible();

  // The search finds an article by a word of its text, not of its title.
  await page.getByRole("searchbox", { name: "Search help" }).fill("drag");
  const results = page.getByRole("region", { name: "Search results" });
  await results.getByRole("button", { name: "Visit builder" }).click();
  await expect(page.getByRole("article", { name: "Visit builder" })).toBeVisible();

  // «Help» of the top bar from any screen.
  await page.goto("/projects");
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(page).toHaveURL(/\/help/);
  await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();
});

test("S7-9: the observer's help has no article of the Project admin", async ({ page }) => {
  await signIn(page, USERS.observer);
  await expect(page.getByRole("region", { name: "This month" })).toBeVisible();
  await page.getByRole("link", { name: "Help", exact: true }).click();
  await expect(tree(page).getByRole("heading", { name: "Client observer" })).toBeVisible();
  await expect(tree(page).getByRole("heading", { name: "Project admin" })).toHaveCount(0);
  await expect(tree(page).getByRole("link", { name: "Visit builder" })).toHaveCount(0);
  await expect(tree(page).getByRole("link", { name: "FAQ" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search help" }).fill("drag");
  await expect(
    page.getByRole("region", { name: "Search results" }).getByText("Nothing found."),
  ).toBeVisible();

  // An article of the Project admin by its address: not shown, the first of the observer's is.
  await page.goto("/help?article=project-admin/visit-builder");
  await expect(page.getByRole("article", { name: "Visit builder" })).toHaveCount(0);
  await expect(page.getByRole("article")).toHaveCount(1);
});
