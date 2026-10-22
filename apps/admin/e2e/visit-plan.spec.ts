// Acceptance of task 3.2 (docs/scenarios/slice-3.md): the admin part of S3-2 (a rule from the form
// and rules by file assign outlets and plan visits) and S3-P1 (a row of the rules file with an error
// is listed, the other rows load), then the plan of a day. Runs after outlets.spec.ts: the outlets
// SHOP-001 and SHOP-003 of «Acme Retail» come from there; the field worker is seeded by
// global-setup.ts. Nothing is published for «Acme Retail» yet (visit-template.spec.ts runs later
// and starts from no version): the rules take «Any applicable».
import { expect, type Page, test } from "@playwright/test";
import { PASSWORD, USERS } from "./env";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** `YYYY-MM-DD` in the project's time zone, `days` after today. */
function projectDate(days: number): string {
  const at = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(at);
}

/** Header row 1; row 3 names an outlet the project does not have (S3-P1). */
const RULES_FILE = [
  "user_email,outlet_code,weekdays,position",
  `${USERS.fieldWorker},SHOP-003,Mon Tue Wed Thu Fri Sat Sun,2`,
  `${USERS.fieldWorker},SHOP-404,Mon,`,
].join("\n");

test("S3-2, S3-P1: a rule from the form, a rules file with a bad row, the plan of a day", async ({
  page,
}) => {
  await signIn(page, USERS.projectAdmin);
  await page.getByRole("link", { name: "Visit plan of Acme Retail" }).click();
  await expect(page.getByRole("heading", { name: "Visit plan: Acme Retail" })).toBeVisible();
  await expect(page.getByText("No rules yet: add a rule or import a file.")).toBeVisible();

  // A rule from the form: every day, first in the day.
  await page.getByRole("button", { name: "New rule" }).click();
  const form = page.getByRole("form", { name: "Rule form" });
  await form.getByLabel("Employee").selectOption({ label: USERS.fieldWorker });
  await form.getByLabel("Search outlet").fill("SHOP-001");
  const outlet = form.getByLabel("Outlet", { exact: true });
  await expect(outlet.locator("option")).toHaveText([
    "Choose an outlet…",
    "SHOP-001 · Hypermarket Centre",
  ]);
  await outlet.selectOption({ label: "SHOP-001 · Hypermarket Centre" });
  for (const day of ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]) {
    await form.getByLabel(day, { exact: true }).check();
  }
  await expect(form.getByLabel("Template").locator("option")).toHaveText(["Any applicable"]);
  await form.getByLabel("Order in the day").fill("1");
  await form.getByRole("button", { name: "Create rule" }).click();
  await expect(page.getByRole("status")).toHaveText("Rule created.");
  await expect(form).toHaveCount(0);

  const rules = page.getByRole("table", { name: "Rules" });
  const shop1 = rules.getByRole("row", { name: /SHOP-001/ });
  await expect(shop1).toContainText("Mon, Tue, Wed, Thu, Fri, Sat, Sun");
  await expect(shop1).toContainText("Any applicable");
  await expect(shop1).toContainText("Active");

  // The rules file: the template downloads; one good row and one with an unknown outlet.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download template" }).click();
  expect((await download).suggestedFilename()).toBe("visit-plan-template.csv");
  await page.getByLabel("Rules file").setInputFiles({
    name: "plan.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(RULES_FILE, "utf8"),
  });
  await page.getByRole("button", { name: "Import" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Created:" })).toHaveText(
    "Created: 1, deactivated: 0, unchanged: 0, rows with errors: 1",
  );
  const errors = page.getByRole("table", { name: "Rows with errors" });
  await expect(
    errors.getByRole("row", { name: /No outlet with this code in the project/ }),
  ).toContainText("3");
  await expect(rules.getByRole("row", { name: /SHOP-003/ })).toContainText("Active");

  // The plan of tomorrow: both outlets, by order.
  const plan = page.getByRole("region", { name: "Plan for a day" });
  await plan.getByLabel("Date").fill(projectDate(1));
  const visits = page.getByRole("table", { name: "Planned visits" });
  const rows = visits.getByRole("row");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText("SHOP-001 · Hypermarket Centre");
  await expect(rows.nth(1)).toContainText(USERS.fieldWorker);
  await expect(rows.nth(2)).toContainText("SHOP-003");
  await expect(page.getByText(/Preview from the rules/)).toHaveCount(0);

  // A month ahead is a preview from the rules.
  await plan.getByLabel("Date").fill(projectDate(30));
  await expect(
    page.getByText("Preview from the rules: days after today + 7 are not sent to phones yet."),
  ).toBeVisible();
  await expect(visits.getByRole("row", { name: /SHOP-001/ })).toBeVisible();

  // Deactivating the form's rule takes its outlet out of the plan.
  await plan.getByLabel("Date").fill(projectDate(1));
  await page.getByRole("button", { name: "Deactivate rule of SHOP-001" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Deactivated the rule of SHOP-001" }),
  ).toBeVisible();
  await expect(visits.getByRole("row", { name: /SHOP-001/ })).toHaveCount(0);
  await expect(visits.getByRole("row", { name: /SHOP-003/ })).toBeVisible();

  // The rule assigned its outlet to the field worker; deactivation keeps it (ADR-0039 п. 4).
  await page.getByRole("link", { name: "← Projects" }).click();
  await page.getByRole("link", { name: "Outlets of Acme Retail" }).click();
  await expect(
    page.getByRole("table", { name: "Outlets" }).getByRole("row", { name: /SHOP-001/ }),
  ).toContainText(USERS.fieldWorker);
});

test("an observer gets no visit plan", async ({ page }) => {
  await signIn(page, USERS.observer);
  // One project: the home page first (S5-1), «← Projects» — the list.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "← Projects" }).click();
  await expect(page.getByRole("row", { name: /Acme Retail/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Visit plan/ })).toHaveCount(0);
});
