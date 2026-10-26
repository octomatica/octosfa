// Task L.6 (docs/scenarios/location-log.md, G-1, G-5, G-6, ADR-0124): the location log end to end in
// the admin. A client «Geo» of its own is set up through the admin API as Platform admin: a Project
// admin, a supervisor with one field worker and another field worker outside the team. The Project
// admin turns the log on in the settings; the team worker's phone sends points through the mobile
// API; «Day map» shows them without lines. The supervisor sees the team worker only, the other one by
// a direct link is refused. Turned off, the menu item is gone. Touches no project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import {
  ADMIN_API,
  adminLogin,
  call,
  goToSection,
  MOBILE_API,
  projectMenu,
  signIn,
  signOut,
} from "./api";
import { PASSWORD, USERS } from "./env";

const PA = "geo-pa@e2e.test";
const SUPERVISOR = "geo-sup@e2e.test";
const TEAM = "geo-team@e2e.test";
const OTHER = "geo-other@e2e.test";

interface Geo {
  project: string;
  passwords: Record<string, string>;
  ids: Record<string, string>;
}

async function seed(): Promise<Geo> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Geo" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Geo Field", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  const ids: Record<string, string> = {};
  for (const [email, name, role, boss] of [
    [PA, "Geo Admin", "project_admin", null],
    [SUPERVISOR, "Geo Supervisor", "supervisor", null],
    [TEAM, "Team Walker", "field_worker", SUPERVISOR],
    [OTHER, "Other Walker", "field_worker", null],
  ] as const) {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      {
        method: "POST",
        token,
        body: JSON.stringify({ email, name, role, supervisor_id: boss ? ids[boss] : null }),
      },
    );
    passwords[email] = created.password ?? "";
    ids[email] = created.user.id;
  }
  return { project, passwords, ids };
}

/**
 * Yesterday in UTC, `YYYY-MM-DD`: a past day inside the term. The points are 06:12–07:24 UTC, the
 * same day in Warsaw, so the day of the project matches even right after midnight.
 */
const yesterday = () => new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);

/** The team worker's phone sends a morning of points: the map, a visit with a photo. */
async function sendPoints(geo: Geo, day: string) {
  const { access_token: token } = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: TEAM,
      password: geo.passwords[TEAM],
      device: {
        device_id: "e2e-geo",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.5.0",
      },
    }),
  });
  const visit = randomUUID();
  const at = (time: string) => `${day}T${time}:00+00:00`;
  return call<{ accepted: number; duplicates: number; skipped: number }>(
    `${MOBILE_API}/projects/${geo.project}/location-points`,
    {
      method: "POST",
      token,
      headers: { "x-device-time": new Date().toISOString().replace("Z", "+00:00") },
      body: JSON.stringify({
        points: [
          { source: "day_map", time: "06:12", lat: 54.372, lon: 18.598, accuracy: 35, visit: null },
          { source: "visit_start", time: "07:03", lat: 54.366, lon: 18.61, accuracy: 8, visit },
          { source: "photo", time: "07:10", lat: 54.3661, lon: 18.6102, accuracy: 6, visit },
          { source: "visit_finish", time: "07:24", lat: 54.366, lon: 18.6101, accuracy: 9, visit },
        ].map((p) => ({
          id: randomUUID(),
          source: p.source,
          lat: p.lat,
          lon: p.lon,
          accuracy_m: p.accuracy,
          measured_at: at(p.time),
          visit_id: p.visit,
        })),
      }),
    },
  );
}

async function saveLocationLog(page: Page) {
  const form = page.getByRole("form", { name: "Location log" });
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved")).toBeVisible();
}

test("G-1, G-5, G-6: «Day map» shows the points of a day, by the team, while the log is on", async ({
  page,
}) => {
  const geo = await seed();
  const day = yesterday();

  // Off by default: the phone's points are skipped and there is no «Day map».
  expect(await sendPoints(geo, day)).toMatchObject({ accepted: 0, skipped: 4 });
  await signIn(page, PA, geo.passwords[PA]);
  await page.getByRole("link", { name: "Geo Field", exact: true }).click();
  await expect(projectMenu(page).getByRole("link", { name: "Visits" })).toBeVisible();
  await expect(projectMenu(page).getByRole("link", { name: "Day map" })).toHaveCount(0);

  await goToSection(page, "Settings");
  const form = page.getByRole("form", { name: "Location log" });
  await form.getByRole("switch", { name: "On" }).check();
  await expect(form.getByRole("note")).toContainText("tell the field workers");
  await saveLocationLog(page);
  expect(await sendPoints(geo, day)).toMatchObject({ accepted: 4 });

  await goToSection(page, "Day map");
  await expect(page.getByRole("heading", { name: "Day map: Geo Field" })).toBeVisible();
  await page.getByLabel("Staff member", { exact: true }).selectOption({ label: "Team Walker" });
  await page.getByLabel("Day", { exact: true }).fill(day);
  const list = page.getByRole("region", { name: "Points of the day" });
  await expect(list.getByText(/^4 points · /)).toBeVisible();
  await expect(list.getByRole("button")).toHaveCount(4);
  for (const [n, source] of [
    [1, "Map in the app"],
    [2, "Visit start"],
    [3, "Photo"],
    [4, "Visit finish"],
  ] as const) {
    await expect(list.getByRole("button").nth(n - 1)).toContainText(source);
  }
  await expect(list.getByText("±35 m")).toBeVisible();
  // No base map in this build; marks and nothing between them.
  const map = page.getByRole("region", { name: "Map of the points" });
  await expect(map.getByRole("button", { name: /^\d\. / })).toHaveCount(4);
  await expect(map.locator("path, polyline")).toHaveCount(0);
  await list.getByRole("button").nth(1).click();
  await expect(map.locator("path.day-map-accuracy")).toHaveCount(1);

  // A supervisor: only the team in the list, another worker by a direct link is refused.
  await signOut(page);
  await signIn(page, SUPERVISOR, geo.passwords[SUPERVISOR]);
  await page.getByRole("link", { name: "Geo Field", exact: true }).click();
  await goToSection(page, "Day map");
  const staff = page.getByLabel("Staff member", { exact: true });
  await expect(staff.locator("option", { hasText: "Team Walker" })).toHaveCount(1);
  await expect(staff.locator("option", { hasText: "Other Walker" })).toHaveCount(0);
  await page.goto(`/projects/${geo.project}/day-map?user=${geo.ids[OTHER]}&date=${day}`);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("region", { name: "Points of the day" })).toHaveCount(0);

  // Turned off: the item is gone for the supervisor too, the phone's points are skipped (G-5).
  const { access_token: token } = await adminLogin(PA, geo.passwords[PA] ?? "");
  await call(`${ADMIN_API}/projects/${geo.project}/location-settings`, {
    method: "PATCH",
    token,
    body: JSON.stringify({ enabled: false }),
  });
  expect(await sendPoints(geo, day)).toMatchObject({ accepted: 0, skipped: 4 });
  await page.goto(`/projects/${geo.project}/visits`);
  await expect(projectMenu(page).getByRole("link", { name: "Visits" })).toBeVisible();
  await expect(projectMenu(page).getByRole("link", { name: "Day map" })).toHaveCount(0);
});
