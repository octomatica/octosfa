// Acceptance of task 5.10 (docs/scenarios/slice-5.md, S5-7, S5-8): the home page of «Acme Audit» —
// a tile shows the same number as the report it opens, «Needs attention» lists staff without a sync
// and overdue tasks, a row opens the filtered report, and a supervisor sees only their team.
// The marts are written straight into `rpt`, as visits-reports.spec.ts does; runs after it (the
// availability question is chosen there). Touches no other project.
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { PASSWORD, USERS } from "./env";

const TEAM = "home-team@e2e.test";
const OTHER = "home-other@e2e.test";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/**
 * Two field workers of «Acme Audit» who never synchronised, one in the seeded supervisor's team,
 * each with planned visits today and yesterday (UTC; one of them is today or yesterday of the
 * project) and an overdue task set by their supervisor (the other one — by themselves: a task the
 * supervisor set would be theirs to see).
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
    const outlet = randomUUID();
    await client.query(
      `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, timezone, active)
       VALUES ($1, $2, $3, 'HOME-1', 'Home shop', 'Europe/Berlin', true)`,
      [T, P, outlet],
    );
    for (const [email, name, boss] of [
      [TEAM, "Home Team", supervisor],
      [OTHER, "Home Other", null],
    ] as const) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO "user" (email, name) VALUES ($1, $2) RETURNING id`,
        [email, name],
      );
      const userId = user.rows[0]?.id ?? "";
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
      for (const day of [daysAgo(0), daysAgo(1)]) {
        await client.query(
          `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [T, P, randomUUID(), day, userId, outlet],
        );
      }
      await client.query(
        `INSERT INTO rpt.fact_task (tenant_id, project_id, task_id, author_id, assignee_id, outlet_id,
           created_at, created_date, due_date, status, photo_required)
         VALUES ($1, $2, $3, $4, $5, $6, now() - interval '10 days', $7, $8, 'open', false)`,
        [T, P, randomUUID(), boss ?? userId, userId, outlet, daysAgo(10), daysAgo(5)],
      );
    }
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

const attention = (page: Page) => page.getByRole("region", { name: "Needs attention" });

test("5.10: the home page of a project and of a supervisor's team", async ({ page }) => {
  await seed();
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await page.getByRole("link", { name: "Home of Acme Audit" }).click();
  await expect(page.getByRole("heading", { name: "Acme Audit" })).toBeVisible();

  // S5-7: the rows of «Needs attention».
  const rows = attention(page);
  await expect(rows.getByRole("link", { name: /Home Team\s*Never synced/ })).toBeVisible();
  await expect(rows.getByRole("link", { name: /Home Other\s*Never synced/ })).toBeVisible();
  await expect(rows.getByRole("link", { name: /Home Team · Home shop/ })).toBeVisible();
  await expect(rows.getByRole("link", { name: /Home Other · Home shop/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Visits by day" })).toBeVisible();
  const sections = page.getByRole("navigation", { name: "Sections" });
  await expect(sections.getByRole("link", { name: /^Visit builder/ })).toBeVisible();

  // A tile opens its report for this month with the same number.
  const tile = page.getByRole("link", { name: /^Plan completion: / });
  const value = ((await tile.getAttribute("aria-label")) ?? "").split(": ")[1]?.split(",")[0];
  await tile.click();
  await expect(page).toHaveURL(/period=this_month/);
  await expect(page.getByRole("status", { name: "Plan completion" })).toHaveText(value ?? "");

  // A row without a sync opens team activity for that employee.
  await page.goBack();
  await attention(page)
    .getByRole("link", { name: /Home Team\s*Never synced/ })
    .click();
  await expect(page.getByRole("heading", { name: "Team activity", level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/period=today&user=/);
  await expect(
    page.getByRole("region", { name: "Team activity: rows" }).getByText("Home Team"),
  ).toBeVisible();

  // The SKU filter of «Availability (OOS)» (where an OOS row of the home page leads).
  await page.getByRole("link", { name: "← Reports" }).click();
  await page.getByRole("link", { name: "Availability (OOS)" }).click();
  await page.getByLabel("SKU", { exact: true }).selectOption({ label: "Cola 0.5" });
  await expect(page).toHaveURL(/product=/);
  await expect(
    page.getByRole("region", { name: "OOS by SKU, chain and region: rows" }).getByText("Cola 0.5"),
  ).toBeVisible();

  // S5-8: the supervisor sees only their team.
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await signIn(page, USERS.supervisor);
  await page.getByRole("link", { name: "Home of Acme Audit" }).click();
  await expect(
    attention(page).getByRole("link", { name: /Home Team\s*Never synced/ }),
  ).toBeVisible();
  await expect(attention(page).getByRole("link", { name: /Home Team · Home shop/ })).toBeVisible();
  await expect(attention(page).getByText("Home Other")).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "Sections" })
      .getByRole("link", { name: /^Visit builder/ }),
  ).toHaveCount(0);
});
