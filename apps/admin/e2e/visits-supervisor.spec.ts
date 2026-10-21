// Acceptance of task 4.5 (docs/scenarios/slice-4.md, S4-3): a supervisor in the admin app sees the
// visits and the refused uploads of their team and not those of another employee; a visit of
// another employee by a direct link is «No such visit». The team and its visits are written straight
// into the tables of «Acme Audit» (the project of the seeded supervisor): users and the org
// structure come from the screens of task 4.4, visits — from the mobile API (visits.spec.ts).
// Runs after visit-builder.spec.ts, which publishes a version of «Acme Audit», and touches no
// other project.
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { PASSWORD, USERS } from "./env";

const TEAM_WORKER = "team-worker@e2e.test";
const OTHER_WORKER = "other-worker@e2e.test";

interface Seeded {
  project: string;
  teamVisit: string;
  otherVisit: string;
}

/**
 * Two field workers of «Acme Audit»: one reports to the seeded supervisor, the other to nobody; an
 * outlet, a visit of each and a refused upload of each.
 */
async function seed(): Promise<Seeded> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ id: string; tenant_id: string }>(
      "SELECT id, tenant_id FROM project WHERE name = 'Acme Audit'",
    );
    const project = rows[0];
    if (!project) throw new Error("no «Acme Audit»");
    const { id, tenant_id: tenant } = project;
    const supervisor = await client.query<{ id: string }>(
      `SELECT id FROM "user" WHERE email = $1`,
      [USERS.supervisor],
    );
    const supervisorId = supervisor.rows[0]?.id;
    const workers: Record<string, string> = {};
    for (const [email, name, boss] of [
      [TEAM_WORKER, "Team Worker", supervisorId],
      [OTHER_WORKER, "Other Worker", null],
    ] as const) {
      const user = await client.query<{ id: string }>(
        `INSERT INTO "user" (email, name, password_hash)
         SELECT $1, $2, password_hash FROM "user" WHERE email = $3 RETURNING id`,
        [email, name, USERS.supervisor],
      );
      const userId = user.rows[0]?.id ?? "";
      workers[email] = userId;
      await client.query(
        `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
         VALUES ($1, $2, $3, 'field_worker', $4)`,
        [tenant, id, userId, boss],
      );
    }
    const outlet = randomUUID();
    await client.query(
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, 'TEAM-001', 'Team shop', 'Europe/Berlin')`,
      [outlet, tenant, id],
    );
    const version = await client.query<{ version: number | null }>(
      "SELECT max(version) AS version FROM config_version WHERE project_id = $1",
      [id],
    );
    const configVersion = version.rows[0]?.version;
    if (configVersion === null || configVersion === undefined) {
      throw new Error("«Acme Audit» has no published version: run after visit-builder.spec.ts");
    }
    const visits = { team: randomUUID(), other: randomUUID() };
    for (const [visitId, email, day] of [
      [visits.team, TEAM_WORKER, "2026-10-20"],
      [visits.other, OTHER_WORKER, "2026-10-19"],
    ] as const) {
      await client.query(
        `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version,
                            template_key, status, started_at, finished_at, local_date, device_time,
                            received_at, content_hash)
         VALUES ($1, $2, $3, $4, $5, $6, 'e2e_team', 'completed', $7::date + time '08:00',
                 $7::date + time '08:20', $7::date, $7::date + time '08:21',
                 $7::date + time '08:22', $8)`,
        [visitId, tenant, id, workers[email], outlet, configVersion, day, `h-${visitId}`],
      );
      await client.query(
        `INSERT INTO visit_rejection (tenant_id, project_id, user_id, visit_id, outlet_id, revision,
                                      status_code, code, received_at)
         VALUES ($1, $2, $3, $4, $5, 1, 422, $6, $7::date + time '09:00')`,
        [
          tenant,
          id,
          workers[email],
          randomUUID(),
          outlet,
          email === TEAM_WORKER ? "outlet_not_assigned" : "unknown_template",
          day,
        ],
      );
    }
    return { project: id, teamVisit: visits.team, otherVisit: visits.other };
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

test("S4-3: a supervisor sees the visits and refused uploads of the team only", async ({
  page,
}) => {
  const seeded = await seed();
  await signIn(page, USERS.supervisor);

  await page.getByRole("link", { name: "Visits of Acme Audit" }).click();
  await expect(page.getByRole("heading", { name: "Visits: Acme Audit" })).toBeVisible();
  const grid = page.getByRole("region", { name: "Visits" });
  await expect(grid.getByText("Team Worker")).toBeVisible();
  await expect(grid.getByText("Other Worker")).toHaveCount(0);
  await expect(
    page.getByLabel("Employee").locator("option", { hasText: "Other Worker" }),
  ).toHaveCount(0);

  await grid.getByRole("link", { name: "Open visit at TEAM-001 on 2026-10-20" }).click();
  await expect(page.getByRole("heading", { name: "Visit: TEAM-001 · Team shop" })).toBeVisible();
  await expect(page.getByText("Team Worker")).toBeVisible();

  // A visit of another employee by a direct link: as if there were none (404).
  await page.goto(`/projects/${seeded.project}/visits/${seeded.otherVisit}`);
  await expect(page.getByText("No such visit in this project.")).toBeVisible();

  await page.goto("/projects");
  await page.getByRole("link", { name: "Rejected uploads of Acme Audit" }).click();
  await expect(page.getByRole("heading", { name: "Rejected uploads: Acme Audit" })).toBeVisible();
  const journal = page.getByRole("region", { name: "Rejected uploads" });
  await expect(
    journal.getByText("Outlet is not assigned and the template allows no unplanned visits"),
  ).toBeVisible();
  await expect(journal.getByText("Team Worker")).toBeVisible();
  await expect(journal.getByText("Other Worker")).toHaveCount(0);
  await expect(journal.getByText("Template is not in its version")).toHaveCount(0);
});
