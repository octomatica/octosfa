// Acceptance of task 5.7 (docs/scenarios/slice-5.md, S5-3, S5-4, S5-8): «Plan completion» and
// «Availability» on report marts of «Acme Audit», the availability question chosen in the settings
// «Reports», a group of the pivot opened by a new query, and a supervisor who sees only their team.
// The marts are written straight into `rpt` (the worker that fills them is not part of this stack);
// the members — into the tables, as visits-supervisor.spec.ts does. Runs after visit-builder.spec.ts,
// which publishes «Acme Audit» with two Yes/No questions of a per_product block (`display_ok`,
// `on_shelf`): the availability question is not chosen by itself. Touches no other project.
// Task 7.13 adds «Answers» on the same marts (second test).
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { PASSWORD, USERS } from "./env";

// Required at run time: Playwright's own loader cannot link exceljs' dependencies as an import.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof import("exceljs");

const TEAM = "rpt-team@e2e.test";
const OTHER = "rpt-other@e2e.test";

/** A day `n` days ago (UTC): far enough from midnight to be in the past in the project's zone too. */
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Two field workers of «Acme Audit» (one in the seeded supervisor's team), an outlet and a SKU, and
 * their marts: the team worker has 2 planned visits (1 done, 1 missed), the other — 1 done; the
 * team worker found the SKU missing, the other found it on the shelf.
 */
async function seed(): Promise<void> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string; tenant_id: string }>(
      "SELECT id, tenant_id FROM project WHERE name = 'Acme Audit'",
    );
    const project = rows[0];
    if (!project) throw new Error("no «Acme Audit»");
    const { id: P, tenant_id: T } = project;
    const sup = await client.query<{ id: string }>(`SELECT id FROM "user" WHERE email = $1`, [
      USERS.supervisor,
    ]);
    const supervisor = sup.rows[0]?.id ?? null;
    const workers: Record<string, string> = {};
    for (const [email, name, boss] of [
      [TEAM, "Report Team", supervisor],
      [OTHER, "Report Other", null],
    ] as const) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO "user" (email, name) VALUES ($1, $2) RETURNING id`,
        [email, name],
      );
      const userId = user.rows[0]?.id ?? "";
      workers[email] = userId;
      await client.query(
        `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
         VALUES ($1, $2, $3, 'field_worker', $4)`,
        [T, P, userId, boss],
      );
      await client.query(
        `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role, supervisor_id)
         VALUES ($1, $2, $3, $4, 'field_worker', $5)`,
        [T, P, userId, name, boss],
      );
    }
    const outlet = randomUUID();
    const sku = randomUUID();
    await client.query(
      `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
       VALUES ($1, $2, $3, 'RPT-1', 'Report shop', 'Zabka', 'North', 'Europe/Berlin', true)`,
      [T, P, outlet],
    );
    await client.query(
      `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, active)
       VALUES ($1, $2, $3, 'COLA', 'Cola 0.5', true)`,
      [T, P, sku],
    );
    const visit = async (user: string, day: string, onShelf: boolean) => {
      const visitId = randomUUID();
      await client.query(
        `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, supervisor_id,
           outlet_id, config_version, template_key, status, started_at, finished_at, duration_seconds,
           revision, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 1, 'store_visit', 'completed', $4::date + time '08:00',
           $4::date + time '08:20', 1200, 1, $4::date + time '08:21')`,
        [T, P, visitId, day, user, user === workers[TEAM] ? supervisor : null, outlet],
      );
      await client.query(
        `INSERT INTO rpt.fact_answer (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
           product_id, question_key, val_bool)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'on_shelf', $8)`,
        [T, P, visitId, day, user, outlet, sku, onShelf],
      );
      return visitId;
    };
    const plan = (user: string, day: string, visitId: string | null) =>
      client.query(
        `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id,
           visit_id, visit_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [T, P, randomUUID(), day, user, outlet, visitId, visitId ? "completed" : null],
      );
    const team = workers[TEAM] ?? "";
    const other = workers[OTHER] ?? "";
    await plan(team, daysAgo(3), await visit(team, daysAgo(3), false));
    await plan(team, daysAgo(2), null);
    await plan(other, daysAgo(2), await visit(other, daysAgo(2), true));
  } finally {
    await client.end();
  }
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

const kpi = (page: Page) => page.getByRole("status", { name: "Plan completion" });

test("5.7: reports of a project, the availability question, a supervisor's team", async ({
  page,
}) => {
  await seed();
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await page.getByRole("link", { name: "Reports of Acme Audit" }).click();
  await expect(page.getByRole("heading", { name: "Reports: Acme Audit" })).toBeVisible();
  const list = page.getByRole("table", { name: "Reports" });
  await expect(list.getByRole("link")).toHaveCount(8);
  await expect(
    list.getByText("Not set up: choose the availability question in the project settings"),
  ).toBeVisible();

  // S5-3: plan, done and missed by employee and day; KPI = done / (done + missed).
  await list.getByRole("link", { name: "Plan completion" }).click();
  await expect(kpi(page)).toHaveText("66.7%");
  const plan = page.getByRole("region", { name: "Plan and fact by staff and day: rows" });
  await expect(plan.getByText("Report Team")).toBeVisible();
  await expect(plan.getByText("Report Other")).toBeVisible();
  // A filter goes to the URL and narrows every view.
  await page.getByLabel("Employee").selectOption({ label: "Report Other" });
  await expect(page).toHaveURL(/user=/);
  await expect(kpi(page)).toHaveText("100%");
  await expect(plan.getByText("Report Team")).toHaveCount(0);

  // S5-4: not set up until the question is chosen in the settings «Reports».
  await page.getByRole("link", { name: "← Reports" }).click();
  await page.getByRole("link", { name: "Availability (OOS)" }).click();
  await expect(page.getByText("This report is not set up yet.")).toBeVisible();
  await page.getByRole("link", { name: "project settings" }).click();
  const reports = page.getByRole("form", { name: "Reports" });
  await reports.getByLabel("Availability question").selectOption({ label: "On shelf?" });
  await reports.getByRole("button", { name: "Save" }).click();
  await expect(reports.getByText("Saved")).toBeVisible();

  await page.goBack();
  const oos = page.getByRole("region", { name: "OOS by SKU, chain and region: rows" });
  await expect(oos.getByText("Cola 0.5")).toBeVisible();
  await expect(oos.getByText("50%")).toBeVisible();
  await oos.getByRole("button", { name: "Expand Cola 0.5" }).click();
  await expect(oos.getByText("Zabka")).toBeVisible();
  await expect(page.getByRole("img", { name: "OOS by week" })).toBeVisible();

  // S5-8: the supervisor sees their team only, whatever the filters.
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, USERS.supervisor);
  await page.getByRole("link", { name: "Reports of Acme Audit" }).click();
  await page.getByRole("link", { name: "Plan completion" }).click();
  await expect(kpi(page)).toHaveText("50%");
  await expect(plan.getByText("Report Team")).toBeVisible();
  await expect(plan.getByText("Report Other")).toHaveCount(0);
  await expect(
    page.getByLabel("Employee").locator("option", { hasText: "Report Other" }),
  ).toHaveCount(0);
});

// Task 7.13 (S7-10, ADR-0087) on the marts of the test above: a row per answer of «On shelf?»,
// filters of the screen, and the Excel file of the same columns made by the worker.
test("7.13: «Answers» — a row per answer, the filters, the Excel file", async ({ page }) => {
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await page.getByRole("link", { name: "Reports of Acme Audit" }).click();
  await page.getByRole("table", { name: "Reports" }).getByRole("link", { name: "Answers" }).click();
  const table = page.getByRole("region", { name: "Answers: table" });
  const rows = table.getByRole("row").filter({ hasText: "On shelf?" });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Report Team" })).toContainText("No");
  await expect(rows.filter({ hasText: "Report Other" })).toContainText("Yes");
  await expect(rows.first()).toContainText("Cola 0.5");
  await expect(rows.first()).toContainText("Zabka");

  // Filters go to the URL and narrow the rows.
  await page.getByLabel("Question").selectOption({ label: "On shelf?" });
  await expect(page).toHaveURL(/question=on_shelf/);
  await page.getByLabel("Employee").selectOption({ label: "Report Other" });
  await expect(page).toHaveURL(/user=/);
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Report Other");

  // Excel: the same columns without the data of the row, the value typed.
  await page.getByRole("button", { name: "Excel" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "The file is ready" })).toBeVisible({
    timeout: 60_000,
  });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  const saved = await download;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await saved.path());
  const sheet = workbook.getWorksheet("Answers");
  expect(sheet?.getRow(1).values).toEqual([
    undefined,
    "Date",
    "Outlet",
    "Chain",
    "Region",
    "Staff member",
    "Question",
    "SKU",
    "Value",
  ]);
  expect(sheet?.rowCount).toBe(2);
  const row = sheet?.getRow(2);
  expect([row?.getCell(3).value, row?.getCell(5).value, row?.getCell(6).value]).toEqual([
    "Zabka",
    "Report Other",
    "On shelf?",
  ]);
  expect(row?.getCell(8).value).toBe(true);
});
