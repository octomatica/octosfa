// Acceptance of task 5.11 (docs/scenarios/slice-5.md, S5-1, S5-9; ADR-0074): the client observer of
// «Acme Retail» signs in straight to its home page, reads the client reports and sees no agency
// sections; with «Hide staff names from the client» on, «Plan completion» has no names and no
// «Employee» filter. The marts are written straight into `rpt`, as visits-reports.spec.ts does.
// The setting is turned off again at the end: other specs read «Acme Retail» as the observer.
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { goToSection, projectMenu } from "./api";
import { API_URL, PASSWORD, USERS } from "./env";

const ADMIN_API = `${API_URL}/api/admin/v1`;
const WORKER = "obs-worker@e2e.test";
const NAME = "Observed Worker";

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/** A field worker of «Acme Retail» with one planned and done visit in the marts; the project id. */
async function seed(): Promise<string> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string; tenant_id: string }>(
      "SELECT id, tenant_id FROM project WHERE name = 'Acme Retail'",
    );
    const project = rows[0];
    if (!project) throw new Error("no «Acme Retail»");
    const { id: P, tenant_id: T } = project;
    const user = await client.query<{ id: string }>(
      `INSERT INTO "user" (email, name) VALUES ($1, $2) RETURNING id`,
      [WORKER, NAME],
    );
    const userId = user.rows[0]?.id ?? "";
    await client.query(
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'field_worker')`,
      [T, P, userId],
    );
    await client.query(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role)
       VALUES ($1, $2, $3, $4, 'field_worker')`,
      [T, P, userId, NAME],
    );
    const outlet = randomUUID();
    await client.query(
      `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
       VALUES ($1, $2, $3, 'OBS-1', 'Observed shop', 'Zabka', 'North', 'Europe/Warsaw', true)`,
      [T, P, outlet],
    );
    const visit = randomUUID();
    const day = daysAgo(2);
    await client.query(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
         config_version, template_key, status, started_at, finished_at, duration_seconds, revision,
         received_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'store_visit', 'completed', $4::date + time '08:00',
         $4::date + time '08:20', 1200, 1, $4::date + time '08:21')`,
      [T, P, visit, day, userId, outlet],
    );
    await client.query(
      `INSERT INTO rpt.fact_plan (tenant_id, project_id, plan_id, plan_date, user_id, outlet_id,
         visit_id, visit_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed')`,
      [T, P, randomUUID(), day, userId, outlet, visit],
    );
    return P;
  } finally {
    await client.end();
  }
}

/** Turns «Hide staff names from the client» of the project on or off as its Project admin. */
async function hideNames(project: string, hide: boolean): Promise<void> {
  const login = await fetch(`${ADMIN_API}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: USERS.projectAdmin, password: PASSWORD }),
  });
  const { access_token } = (await login.json()) as { access_token: string };
  const res = await fetch(`${ADMIN_API}/projects/${project}/report-settings`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${access_token}` },
    body: JSON.stringify({ hide_staff_names: hide }),
  });
  if (!res.ok) throw new Error(`report-settings: ${res.status} ${await res.text()}`);
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("S5-1, S5-9: the observer signs in to the home page, reads client reports, names hidden", async ({
  page,
}) => {
  const project = await seed();
  await signIn(page, USERS.observer);

  // S5-1: one project — straight to its home page; sections of the client only.
  await expect(page).toHaveURL(new RegExp(`/projects/${project}$`));
  await expect(page.getByRole("heading", { name: "Acme Retail" })).toBeVisible();
  await expect(page.getByRole("region", { name: "This month" })).toBeVisible();
  const sections = projectMenu(page);
  // Home, Reports and Visits; «Orders» only while orders are on, and «Acme Retail» has them off
  // (ADR-0136 п. 7).
  await expect(sections.getByRole("link", { name: "Visits" })).toBeVisible();
  await expect(sections.getByRole("link")).toHaveCount(3);
  await expect(sections.getByRole("link", { name: "Orders" })).toHaveCount(0);
  await expect(sections.getByRole("link", { name: "Tasks" })).toHaveCount(0);

  await goToSection(page, "Reports");
  const list = page.getByRole("table", { name: "Reports" });
  await expect(list.getByRole("link")).toHaveCount(6);
  await expect(list.getByRole("link", { name: "Team activity" })).toHaveCount(0);

  await list.getByRole("link", { name: "Plan completion" }).click();
  const plan = page.getByRole("region", { name: "Plan and fact by staff and day: rows" });
  await expect(plan.getByText(NAME)).toBeVisible();
  await expect(page.getByLabel("Employee")).toBeVisible();

  // S5-9: with names hidden the same report is by day, with no names and no «Employee» filter.
  await hideNames(project, true);
  try {
    await page.reload();
    await expect(page.getByRole("status", { name: "Plan completion" })).toHaveText("100%");
    await expect(plan).toBeVisible();
    await expect(page.getByText(NAME)).toHaveCount(0);
    await expect(page.getByLabel("Employee")).toHaveCount(0);
    await expect(page.getByLabel("Supervisor")).toHaveCount(0);
  } finally {
    await hideNames(project, false);
  }
});
