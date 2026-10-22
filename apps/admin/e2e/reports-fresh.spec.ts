// Acceptance of task 5.14 (docs/scenarios/slice-5.md, S5-1, S5-2, S5-8): the end-to-end path of the
// reports through the mart worker of the stack (global-setup.ts), with nothing written into `rpt`.
// A client «Zeta» of its own is set up through the admin API as Platform admin: a project with a
// supervisor, two field workers (one in the supervisor's team) and a client observer. The workers
// send their visits through the mobile API as the app does; within a minute the reports show them
// (S5-2). The observer sees its own project and not the project of client «Acme», and the other way
// round (S5-1); the supervisor sees only the team (S5-8). «Excel» of «Team activity» gives a workbook
// with the same visits (S5-6), prepared by the worker. Touches no project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createRequire } from "node:module";
import { expect, type Page, test } from "@playwright/test";
import { API_URL, MINIO_HOST, MINIO_PORT, PASSWORD, USERS } from "./env";

const ADMIN_API = `${API_URL}/api/admin/v1`;
const MOBILE_API = `${API_URL}/api/mobile/v1`;

/** RFC-5 «Обновление витрин»: a visit is in the reports within a minute of its arrival. */
const FRESHNESS_MS = 60_000;

// Required at run time: Playwright's own loader cannot link exceljs' dependencies as an import.
const ExcelJS = createRequire(import.meta.url)("exceljs") as typeof import("exceljs");

const TEAM = "Zeta Team";
const OTHER = "Zeta Other";

const DOCUMENT = {
  schema_version: 1,
  config_version: 1,
  published_at: "2026-10-22T09:00:00Z",
  currency: "EUR",
  templates: [
    {
      key: "zeta_visit",
      title: "Zeta visit",
      allow_unplanned: true,
      blocks: [
        {
          key: "zeta_shelf",
          title: "Shelf",
          required: true,
          repeat: { mode: "single" },
          questions: [
            { key: "zeta_photo", type: "photo", label: "Shelf photo", max_count: 1 },
            { key: "zeta_ok", type: "boolean", label: "Shelf in order?", required: true },
          ],
        },
      ],
    },
  ],
};

async function call<T>(url: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("authorization", `Bearer ${init.token}`);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(url, { ...init, headers });
  const text = await res.text();
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${url}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : (undefined as T);
}

/** Status of an admin API `GET` with the token. */
async function status(path: string, token: string): Promise<number> {
  const res = await fetch(`${ADMIN_API}${path}`, { headers: { authorization: `Bearer ${token}` } });
  await res.body?.cancel();
  return res.status;
}

const adminLogin = (email: string, password: string) =>
  call<{ access_token: string; user: { memberships: { project_id: string }[] } }>(
    `${ADMIN_API}/auth/login`,
    { method: "POST", body: JSON.stringify({ email, password }) },
  );

/** PUT of a file by a presigned link, to MinIO on the host port with the signed Host header. */
function putPhoto(link: { url: string; headers: Record<string, string> }, body: Buffer) {
  const url = new URL(link.url);
  expect(url.host).toBe(MINIO_HOST);
  return new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: MINIO_PORT,
        method: "PUT",
        path: `${url.pathname}${url.search}`,
        headers: { ...link.headers, host: url.host, "content-length": body.length },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

/** A real JPEG, drawn by the browser. */
async function jpegOf(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#27a";
      ctx.fillRect(0, 0, 32, 24);
    }
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
}

interface Zeta {
  project: string;
  /** Email → password shown once by the API. */
  passwords: Record<string, string>;
  /** When the last visit and its photo were accepted. */
  sentAt: number;
}

/**
 * Client «Zeta» with project «Zeta Fresh» and its members, a published template and an outlet;
 * a visit with a photo of each field worker sent now through the mobile API.
 */
async function seed(jpeg: Buffer): Promise<Zeta> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Zeta" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Zeta Fresh", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  const addUser = async (email: string, name: string, role: string, supervisorId?: string) => {
    const created = await call<{ user: { id: string }; password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      {
        method: "POST",
        token,
        body: JSON.stringify({ email, name, role, supervisor_id: supervisorId ?? null }),
      },
    );
    passwords[email] = created.password ?? "";
    return created.user.id;
  };
  const supervisor = await addUser("zeta-sup@e2e.test", "Zeta Supervisor", "supervisor");
  await addUser("zeta-team@e2e.test", TEAM, "field_worker", supervisor);
  await addUser("zeta-other@e2e.test", OTHER, "field_worker");
  await addUser("zeta-client@e2e.test", "Zeta Client", "observer");

  const draftUrl = `${ADMIN_API}/projects/${project}/config-draft`;
  const draft = await call<{ revision: number }>(draftUrl, { token });
  const saved = await call<{ revision: number }>(draftUrl, {
    method: "PUT",
    token,
    body: JSON.stringify({ revision: draft.revision, document: DOCUMENT }),
  });
  const published = await call<{ version: number }>(`${draftUrl}/publish`, {
    method: "POST",
    token,
    body: JSON.stringify({ revision: saved.revision }),
  });
  const csv = `external_code,name,address,city,latitude,longitude,timezone\nZETA-1,Zeta shop,2 Long st,Warsaw,52.2297,21.0122,Europe/Warsaw\n`;
  await call(`${ADMIN_API}/projects/${project}/outlets/import`, {
    method: "POST",
    token,
    body: JSON.stringify({ format: "csv", content_base64: Buffer.from(csv).toString("base64") }),
  });
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=ZETA-1`,
    { token },
  );
  const outletId = outlets.outlets[0]?.id ?? "";
  expect(outletId).not.toBe("");

  // A visit of a minute that has just ended: today in the outlet's zone (see `awayFromMidnight`).
  const now = Date.now();
  // The minute of S5-2 counts from the first visit accepted.
  let sentAt: number | undefined;
  const visit = async (email: string, photo: string) => {
    const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
      method: "POST",
      body: JSON.stringify({
        email,
        password: passwords[email],
        device: {
          device_id: `e2e-${email}`,
          model: "Pixel 8",
          os_version: "Android 15",
          app_version: "0.5.0",
        },
      }),
    });
    await call(`${MOBILE_API}/projects/${project}/visits/${randomUUID()}`, {
      method: "PUT",
      token: mobile.access_token,
      headers: { "x-device-time": new Date().toISOString() },
      body: JSON.stringify({
        outlet_id: outletId,
        config_version: published.version,
        template_key: "zeta_visit",
        revision: 1,
        started_at: new Date(now - 90_000).toISOString(),
        finished_at: new Date(now - 30_000).toISOString(),
        start: { latitude: 52.2297, longitude: 21.0122, accuracy_m: 5 },
        finish: { latitude: 52.2297, longitude: 21.0122, accuracy_m: 5 },
        answers: [
          { key: "zeta_ok", value: true },
          { key: "zeta_photo", value: [photo] },
        ],
        photos: [
          {
            id: photo,
            question_key: "zeta_photo",
            taken_at: new Date(now - 60_000).toISOString(),
            source: "camera",
          },
        ],
      }),
    });
    sentAt ??= Date.now();
    const photoUrl = (step: string) => `${MOBILE_API}/projects/${project}/photos/${photo}/${step}`;
    const link = await call<{ url: string; headers: Record<string, string> }>(
      photoUrl("upload-url"),
      { method: "POST", token: mobile.access_token },
    );
    expect(await putPhoto(link, jpeg)).toBe(200);
    await call(photoUrl("complete"), {
      method: "POST",
      token: mobile.access_token,
      body: JSON.stringify({
        size_bytes: jpeg.length,
        sha256: createHash("sha256").update(jpeg).digest("hex"),
      }),
    });
  };
  await visit("zeta-team@e2e.test", randomUUID());
  await visit("zeta-other@e2e.test", randomUUID());
  return { project, passwords, sentAt: sentAt ?? Date.now() };
}

/** Minutes since midnight in Europe/Warsaw, the zone of the outlet and of the project. */
function warsawMinutes(): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
}

/**
 * Milliseconds to wait so that the visits and the minute of checks stay within one day (and one
 * month) in Warsaw: «today» of the reports and «this month» of the tiles would move otherwise.
 */
function awayFromMidnight(): number {
  const m = warsawMinutes();
  if (m >= 23 * 60 + 56) return (24 * 60 + 5 - m) * 60_000;
  if (m < 5) return (5 - m) * 60_000;
  return 0;
}

async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Opens a report of the project from its list of reports. */
async function openReport(page: Page, project: string, title: string) {
  await page.goto(`/projects/${project}/reports`);
  await page.getByRole("table", { name: "Reports" }).getByRole("link", { name: title }).click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
}

/** Tile values of the project's home page, as the API gives them to the user. */
async function homeTiles(project: string, token: string): Promise<Record<string, number | null>> {
  const home = await call<{ tiles: { key: string; value: number | null }[] }>(
    `${ADMIN_API}/projects/${project}/home`,
    { token },
  );
  return Object.fromEntries(home.tiles.map((t) => [t.key, t.value]));
}

test("S5-2, S5-6, S5-1, S5-8: visits sent through the API reach the reports, the Excel file, the client and the team", async ({
  page,
}) => {
  const wait = awayFromMidnight();
  test.setTimeout(180_000 + wait);
  await page.waitForTimeout(wait);
  await page.goto("/login");
  const zeta = await seed(await jpegOf(page));

  // S5-2: within a minute of their arrival the visits are counted in «Team activity» of today
  // (its rows are the staff, so a row alone proves nothing) and the photos on the home page.
  await signIn(page, USERS.platformAdmin);
  await expect(page.getByRole("link", { name: "Zeta", exact: true })).toBeVisible();
  await openReport(page, zeta.project, "Team activity");
  const activity = page.getByRole("region", { name: "Team activity: rows" });
  const visits = (name: string) =>
    activity.getByRole("row").filter({ hasText: name }).locator('[col-id="m0:"]');
  const left = () => Math.max(1_000, FRESHNESS_MS - (Date.now() - zeta.sentAt));
  await expect(async () => {
    await page.reload();
    await expect(visits(TEAM)).toHaveText("1", { timeout: 2_000 });
    await expect(visits(OTHER)).toHaveText("1", { timeout: 2_000 });
  }).toPass({ timeout: left(), intervals: [1_000, 2_000] });
  const { access_token: admin } = await adminLogin(USERS.platformAdmin, PASSWORD);
  await expect
    .poll(async () => (await homeTiles(zeta.project, admin)).photos, { timeout: left() })
    .toBe(2);

  // S5-6: «Excel» of the same report, prepared by the worker: the same visits and «Parameters».
  await page.getByRole("button", { name: "Excel" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "The file is ready" })).toBeVisible({
    timeout: 60_000,
  });
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Download" }).click();
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/\.xlsx$/);
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.readFile(await saved.path());
  // The data sheet comes first, «Parameters» last; how many views get a sheet is not this test's.
  expect(workbook.worksheets.at(-1)?.name).toBe("Parameters");
  const sheet = workbook.worksheets[0];
  const header = (sheet?.getRow(1).values as unknown[]) ?? [];
  const visitsColumn = header.indexOf("Visits");
  expect(visitsColumn).toBeGreaterThan(0);
  const visitsOf = (name: string) => {
    let found: unknown;
    sheet?.eachRow((row, n) => {
      if (n > 1 && (row.values as unknown[]).includes(name))
        found = row.getCell(visitsColumn).value;
    });
    return found;
  };
  expect(visitsOf(TEAM)).toBe(1);
  expect(visitsOf(OTHER)).toBe(1);
  await dialog.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  // S5-1: the client observer lands on its project; the numbers are those of the worker.
  const clientEmail = "zeta-client@e2e.test";
  const client = await adminLogin(clientEmail, zeta.passwords[clientEmail] ?? "");
  expect(await homeTiles(zeta.project, client.access_token)).toMatchObject({
    visits: 2,
    photos: 2,
  });
  await signIn(page, clientEmail, zeta.passwords[clientEmail]);
  await expect(page).toHaveURL(new RegExp(`/projects/${zeta.project}$`));
  await expect(page.getByRole("heading", { name: "Zeta Fresh" })).toBeVisible();
  await page.getByRole("link", { name: /^Photos: 2(,|$)/ }).click();
  const groups = page.getByRole("region", { name: /^Visit at Zeta shop on / });
  await expect(groups).toHaveCount(2);
  await expect(groups.filter({ hasText: TEAM })).toHaveCount(1);
  await expect(groups.filter({ hasText: OTHER })).toHaveCount(1);

  // …and not the project of client «Acme»: not found on the screen and in the API, also by a link
  // to its report; nor Acme's observer the project of «Zeta».
  const acme = await adminLogin(USERS.observer, PASSWORD);
  const acmeProject = acme.user.memberships[0]?.project_id ?? "";
  expect(acmeProject).not.toBe("");
  const acmeReports = await call<{ id: string }[]>(`${ADMIN_API}/projects/${acmeProject}/reports`, {
    token: acme.access_token,
  });
  const acmeReport = acmeReports[0]?.id ?? "";
  expect(acmeReport).not.toBe("");
  await page.goto(`/projects/${acmeProject}`);
  await expect(page.getByRole("alert")).toContainText("Not found");
  await expect(page.getByRole("region", { name: "This month" })).toHaveCount(0);
  await page.goto(`/projects/${acmeProject}/reports/${acmeReport}`);
  await expect(page.getByRole("alert").first()).toContainText("Not found");
  for (const path of ["/home", "/reports"]) {
    expect(await status(`/projects/${acmeProject}${path}`, client.access_token)).toBe(404);
    expect(await status(`/projects/${zeta.project}${path}`, acme.access_token)).toBe(404);
  }
  await page.goto(`/projects/${zeta.project}`);
  await page.getByRole("button", { name: /^User menu/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();

  // S5-8: the supervisor sees the visit and the photo of the team and not the other ones.
  const supEmail = "zeta-sup@e2e.test";
  const sup = await adminLogin(supEmail, zeta.passwords[supEmail] ?? "");
  expect(await homeTiles(zeta.project, sup.access_token)).toMatchObject({ visits: 1, photos: 1 });
  await signIn(page, supEmail, zeta.passwords[supEmail]);
  await expect(page.getByRole("link", { name: "Reports of Zeta Fresh" })).toBeVisible();
  await openReport(page, zeta.project, "Team activity");
  await expect(visits(TEAM)).toHaveText("1");
  await expect(activity.getByText(OTHER)).toHaveCount(0);
  await expect(page.getByLabel("Employee").locator("option", { hasText: OTHER })).toHaveCount(0);
});
