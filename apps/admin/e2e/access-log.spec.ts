// Acceptance of task 7.3 in task 7.16 (docs/scenarios/slice-7.md, S7-5, ADR-0085): Platform admin
// opens the visits of «Acme Retail» and the Access log has the row — who, when, client, project,
// operation; the Project admin of the client does the same and nothing is written; the Access log
// is not the Project admin's: 403 in the API, no link and a redirect in the admin. Changes no data.
import { expect, test } from "@playwright/test";
import { ADMIN_API, adminLogin, call, signIn, signOut, status } from "./api";
import { PASSWORD, USERS } from "./env";

interface Entry {
  at: string;
  user: { id: string; name: string | null };
  tenant: { id: string; name: string | null };
  project: { id: string; name: string | null } | null;
  method: string;
  route: string;
}

const entriesSince = async (since: string, token: string) =>
  (
    await call<{ items: Entry[] }>(`${ADMIN_API}/access-log?from=${encodeURIComponent(since)}`, {
      token,
    })
  ).items;

test("S7-5: a row for Platform admin, none for the Project admin, the page is Platform admin's", async ({
  page,
}) => {
  const pa = await adminLogin(USERS.projectAdmin, PASSWORD);
  const retail = pa.user.memberships[0]?.project_id ?? "";
  expect(retail).not.toBe("");
  const { access_token: admin } = await adminLogin(USERS.platformAdmin, PASSWORD);

  // The Project admin: 403 in the API, no «Access log» in the menu, the address leads home.
  expect(await status("/access-log", pa.access_token)).toBe(403);
  await signIn(page, USERS.projectAdmin);
  await expect(page.getByRole("link", { name: "Projects", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Access log" })).toHaveCount(0);
  await page.goto("/access-log");
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByRole("heading", { name: "Access log" })).toHaveCount(0);

  // …and its visits of its own project write nothing.
  const quiet = new Date(Date.now() - 1_000).toISOString();
  const listed = page.waitForResponse((r) => /\/projects\/[^/]+\/visits(\?|$)/.test(r.url()));
  await page.goto(`/projects/${retail}/visits`);
  await expect(page.getByRole("heading", { name: "Visits" })).toBeVisible();
  expect((await listed).status()).toBe(200);
  await signOut(page);
  expect(await entriesSince(quiet, admin)).toEqual([]);

  // Platform admin opens the same visits: the row is in the Access log.
  const since = new Date(Date.now() - 1_000).toISOString();
  await signIn(page, USERS.platformAdmin);
  await expect(page.getByRole("link", { name: "Access log" })).toBeVisible();
  await page.goto(`/projects/${retail}/visits`);
  await expect(page.getByRole("heading", { name: "Visits" })).toBeVisible();
  // The row of a request is written as the request ends, after the heading may already show.
  await expect(async () => {
    const written = await entriesSince(since, admin);
    expect(written.every((e) => e.user.name === USERS.platformAdmin)).toBe(true);
    expect(written).toContainEqual(
      expect.objectContaining({
        method: "GET",
        route: expect.stringMatching(/\/projects\/:projectId\/visits$/),
        tenant: expect.objectContaining({ name: "Acme" }),
        project: { id: retail, name: "Acme Retail" },
      }),
    );
  }).toPass({ timeout: 10_000 });

  await page.getByRole("link", { name: "Access log" }).click();
  await expect(page.getByRole("heading", { name: "Access log" })).toBeVisible();
  await page.getByLabel("Client").selectOption({ label: "Acme" });
  const log = page.getByRole("region", { name: "Access log" });
  const row = log
    .getByRole("row")
    .filter({ hasText: "Acme Retail" })
    .filter({
      has: page.getByRole("cell", { name: "GET /projects/:projectId/visits", exact: true }),
    })
    .first();
  await expect(row).toBeVisible();
  await expect(row.getByRole("cell").nth(1)).toHaveText(USERS.platformAdmin);
  await expect(row.getByRole("cell").nth(2)).toHaveText("Acme");
  await expect(row.getByRole("cell").nth(5)).toHaveText("200");
});
