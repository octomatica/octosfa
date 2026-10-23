// Acceptance of task 5.8 (docs/scenarios/slice-5.md, S5-5): the photo report of «Acme Audit» —
// photos grouped by visit, the employee filter, the full-size photo and the way to its visit. The
// marts are written straight into `rpt` (the worker that fills them is not part of this stack), the
// visits — into the tables, as visits-supervisor.spec.ts does, so the visit card opens. No thumbnail
// is made here: the feed shows the original (ADR-0067 п. 5). Runs after visit-builder.spec.ts, which
// publishes a version of «Acme Audit», and touches no other project.
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { openSection } from "./api";
import { PASSWORD, USERS } from "./env";

/** A day `n` days ago (UTC): far enough from midnight to be in the past in the project's zone too. */
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

/** Two employees of «Acme Audit» with a visit each: Anna — «before» and «after», Bob — one photo. */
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
    const version = await client.query<{ version: number | null }>(
      "SELECT max(version) AS version FROM config_version WHERE project_id = $1",
      [P],
    );
    const configVersion = version.rows[0]?.version;
    if (configVersion === null || configVersion === undefined) {
      throw new Error("«Acme Audit» has no published version: run after visit-builder.spec.ts");
    }
    const outlet = randomUUID();
    await client.query(
      `INSERT INTO outlet (id, tenant_id, project_id, external_code, name, timezone)
       VALUES ($1, $2, $3, 'PHOTO-1', 'Photo shop', 'Europe/Berlin')`,
      [outlet, T, P],
    );
    await client.query(
      `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, chain, region, timezone, active)
       VALUES ($1, $2, $3, 'PHOTO-1', 'Photo shop', 'Biedronka', 'North', 'Europe/Berlin', true)`,
      [T, P, outlet],
    );
    const employee = async (email: string, name: string) => {
      const user = await client.query<{ id: string }>(
        `INSERT INTO "user" (email, name) VALUES ($1, $2) RETURNING id`,
        [email, name],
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
        [T, P, userId, name],
      );
      return userId;
    };
    const visit = async (userId: string, day: string, photos: [string, number][]) => {
      const visitId = randomUUID();
      await client.query(
        `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version,
                            template_key, status, started_at, finished_at, local_date, device_time,
                            received_at, content_hash)
         VALUES ($1, $2, $3, $4, $5, $6, 'e2e_photos', 'completed', $7::date + time '08:00',
                 $7::date + time '08:20', $7::date, $7::date + time '08:21',
                 $7::date + time '08:22', $8)`,
        [visitId, T, P, userId, outlet, configVersion, day, `h-${visitId}`],
      );
      await client.query(
        `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id,
           outlet_id, config_version, template_key, status, started_at, finished_at,
           duration_seconds, revision, received_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'e2e_photos', 'completed', $4::date + time '08:00',
           $4::date + time '08:20', 1200, 1, $4::date + time '08:21')`,
        [T, P, visitId, day, userId, outlet, configVersion],
      );
      for (const [question, minute] of photos) {
        const photoId = randomUUID();
        await client.query(
          `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date,
             user_id, outlet_id, question_key, source, taken_at, storage_key, uploaded_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'camera', $5::date + time '08:00' + $9 * interval '1 minute',
             $10, $5::date + time '08:30')`,
          [
            T,
            P,
            photoId,
            visitId,
            day,
            userId,
            outlet,
            question,
            minute,
            `${P}/${visitId}/${photoId}.jpg`,
          ],
        );
      }
    };
    await visit(await employee("photo-anna@e2e.test", "Photo Anna"), daysAgo(2), [
      ["shelf_before", 1],
      ["shelf_after", 15],
    ]);
    await visit(await employee("photo-bob@e2e.test", "Photo Bob"), daysAgo(3), [["fridge", 5]]);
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

test("5.8: the photo report by visit, the employee filter, the photo and its visit", async ({
  page,
}) => {
  await seed();
  await signIn(page, USERS.platformAdmin);
  await page.getByRole("link", { name: "Acme", exact: true }).click();
  await openSection(page, "Acme Audit", "Reports");
  await page
    .getByRole("table", { name: "Reports" })
    .getByRole("link", { name: "Photo report" })
    .click();

  // «Before» and «after» of Anna's visit side by side; Bob's visit is a group of its own.
  const anna = page.getByRole("region", { name: /^Visit at Photo shop on / }).filter({
    hasText: "Photo Anna",
  });
  await expect(anna.getByRole("button", { name: /^Open photo / })).toHaveCount(2);
  await expect(page.getByRole("region", { name: /^Visit at Photo shop on / })).toHaveCount(2);

  // The employee filter goes to the URL and leaves Bob's photos only.
  await page.getByLabel("Employee").selectOption({ label: "Photo Bob" });
  await expect(page).toHaveURL(/user=/);
  await expect(anna).toHaveCount(0);
  const bob = page.getByRole("region", { name: /^Visit at Photo shop on / });
  await expect(bob).toHaveCount(1);
  await expect(bob).toContainText("Photo Bob");

  // The full-size photo is a presigned link to the original; from it — the visit card.
  await bob.getByRole("button", { name: /^Open photo / }).click();
  const viewer = page.getByRole("dialog");
  await expect(viewer.getByRole("img")).toHaveAttribute("src", /X-Amz-Signature=/);
  await viewer.getByRole("link", { name: "Open visit" }).click();
  await expect(page.getByRole("heading", { name: "Visit: PHOTO-1 · Photo shop" })).toBeVisible();
  await expect(page.getByText("Photo Bob")).toBeVisible();
});
