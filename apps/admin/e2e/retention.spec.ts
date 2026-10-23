// Acceptance of task 7.4 in task 7.16 (docs/scenarios/slice-7.md, S7-3, ADR-0086): the photo
// retention of a project end to end. A client «Keep» of its own is set up through the admin API as
// Platform admin: a project with a Project admin, a client observer and a field worker who sends a
// visit with two photos through the mobile API, the files uploaded to MinIO. The term is moved by
// writing `expires_at` straight into `photo` (the months are not waited out): two weeks before the
// first deletion the Project admin gets the strip on the home page and the observer does not; a
// longer term moves the dates, a shorter one asks first. Then one photo is past its term: the mart
// worker of the stack (retention every minute, global-setup.ts) deletes its file, the visit card
// and the photo report show the plate, the counts stay. Touches no project of «Acme».
// Fixed emails: like the other specs, it expects a fresh stack (global-setup.ts, `retries: 0`).
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { ADMIN_API, adminLogin, call, jpegOf, MOBILE_API, putPhoto, signIn, signOut } from "./api";
import { MINIO_HOST, MINIO_PORT, PASSWORD, USERS } from "./env";

const PA = "keep-pa@e2e.test";
const CLIENT = "keep-client@e2e.test";
const FIELD = "keep-field@e2e.test";

const DOCUMENT = {
  schema_version: 1,
  config_version: 1,
  published_at: "2026-10-22T09:00:00Z",
  currency: "EUR",
  templates: [
    {
      key: "keep_visit",
      title: "Keep visit",
      allow_unplanned: true,
      blocks: [
        {
          key: "keep_shelf",
          title: "Shelf",
          required: true,
          repeat: { mode: "single" },
          questions: [{ key: "keep_photo", type: "photo", label: "Shelf photo", max_count: 2 }],
        },
      ],
    },
  ],
};

interface Keep {
  project: string;
  visit: string;
  photos: [string, string];
  /** Email → password shown once by the API. */
  passwords: Record<string, string>;
}

/** Client «Keep» with project «Keep Photos», its members, a template and a visit with 2 photos. */
async function seed(jpeg: Buffer): Promise<Keep> {
  const { access_token: token } = await adminLogin(USERS.platformAdmin, PASSWORD);
  const tenant = await call<{ id: string }>(`${ADMIN_API}/tenants`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Keep" }),
  });
  const { id: project } = await call<{ id: string }>(`${ADMIN_API}/tenants/${tenant.id}/projects`, {
    method: "POST",
    token,
    body: JSON.stringify({ name: "Keep Photos", timezone: "Europe/Warsaw" }),
  });
  const passwords: Record<string, string> = {};
  for (const [email, name, role] of [
    [PA, "Keep Admin", "project_admin"],
    [CLIENT, "Keep Client", "observer"],
    [FIELD, "Keep Worker", "field_worker"],
  ]) {
    const created = await call<{ password: string | null }>(
      `${ADMIN_API}/projects/${project}/users`,
      { method: "POST", token, body: JSON.stringify({ email, name, role, supervisor_id: null }) },
    );
    passwords[email ?? ""] = created.password ?? "";
  }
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
  const csv = `external_code,name,address,city,latitude,longitude,timezone\nKEEP-1,Keep shop,3 Long st,Warsaw,52.2297,21.0122,Europe/Warsaw\n`;
  await call(`${ADMIN_API}/projects/${project}/outlets/import`, {
    method: "POST",
    token,
    body: JSON.stringify({ format: "csv", content_base64: Buffer.from(csv).toString("base64") }),
  });
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=KEEP-1`,
    { token },
  );
  const outletId = outlets.outlets[0]?.id ?? "";
  expect(outletId).not.toBe("");

  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: FIELD,
      password: passwords[FIELD],
      device: {
        device_id: "e2e-keep",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.5.0",
      },
    }),
  });
  // An hour ago: the same day in Warsaw as the checks, unless the run starts right after midnight.
  const now = Date.now() - 3_600_000;
  const visit = randomUUID();
  const photos: [string, string] = [randomUUID(), randomUUID()];
  await call(`${MOBILE_API}/projects/${project}/visits/${visit}`, {
    method: "PUT",
    token: mobile.access_token,
    headers: { "x-device-time": new Date().toISOString() },
    body: JSON.stringify({
      outlet_id: outletId,
      config_version: published.version,
      template_key: "keep_visit",
      revision: 1,
      started_at: new Date(now - 90_000).toISOString(),
      finished_at: new Date(now - 30_000).toISOString(),
      start: { latitude: 52.2297, longitude: 21.0122, accuracy_m: 5 },
      finish: { latitude: 52.2297, longitude: 21.0122, accuracy_m: 5 },
      answers: [{ key: "keep_photo", value: photos }],
      photos: photos.map((id) => ({
        id,
        question_key: "keep_photo",
        taken_at: new Date(now - 60_000).toISOString(),
        source: "camera",
      })),
    }),
  });
  for (const photo of photos) {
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
  }
  return { project, visit, photos, passwords };
}

/** Statements as the schema owner: the clock of retention is moved in the table. */
async function owner<T extends pg.QueryResultRow>(text: string, params: unknown[]): Promise<T[]> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    await client.end();
  }
}

/**
 * Photos of the project expire `days` from now (negative — in the past), as if they had been
 * uploaded the project's term earlier.
 */
const expireIn = (project: string, days: number, photo?: string) =>
  owner(
    `UPDATE photo p
        SET expires_at = now() + make_interval(days => $2),
            uploaded_at = now() + make_interval(days => $2)
              - make_interval(months => (SELECT photo_retention_months FROM project WHERE id = p.project_id))
      WHERE p.project_id = $1 AND ($3::uuid IS NULL OR p.id = $3)`,
    [project, days, photo ?? null],
  );

/** Status of a GET by a presigned link, on the host port of MinIO with the signed Host header. */
function getStatus(link: string) {
  const url = new URL(link);
  expect(url.host).toBe(MINIO_HOST);
  return new Promise<number>((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port: MINIO_PORT,
        method: "GET",
        path: `${url.pathname}${url.search}`,
        headers: { host: url.host },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode ?? 0));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

interface CardPhoto {
  id: string;
  url: string | null;
  deleted_at: string | null;
}

const cardPhotos = async (keep: Keep, token: string) =>
  (
    await call<{ photos: CardPhoto[] }>(
      `${ADMIN_API}/projects/${keep.project}/visits/${keep.visit}`,
      {
        token,
      },
    )
  ).photos;

const strip = (page: Page) => page.getByRole("region", { name: "Photo retention" });

let keep: Keep;

test.describe.configure({ mode: "serial" });

test("S7-3: the strip before the first deletion, a longer and a shorter term", async ({ page }) => {
  await page.goto("/login");
  keep = await seed(await jpegOf(page));
  const home = `/projects/${keep.project}`;

  // Far from the first deletion (12 months): no strip.
  await signIn(page, PA, keep.passwords[PA]);
  await page.goto(home);
  await expect(page.getByRole("heading", { name: "Keep Photos" })).toBeVisible();
  await expect(page.getByRole("region", { name: "This month" })).toBeVisible();
  await expect(strip(page)).toHaveCount(0);

  // Two weeks before it: the strip for the Project admin, with the way to the term.
  await expireIn(keep.project, 10);
  await page.reload();
  await expect(strip(page)).toContainText(/^2 photos taken before .+ will be deleted on .+/);
  await strip(page).getByRole("link", { name: "Change retention" }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${keep.project}/settings#photo-retention$`));
  const form = page.getByRole("form", { name: "Photo retention" });
  const months = form.getByLabel("Photo retention, months");
  await expect(months).toHaveValue("12");
  await expect(form.getByText(/^Next deletion: .+ — 2 photos$/)).toBeVisible();

  // Longer: saved at once; every photo not deleted moves, so the strip is gone.
  await months.fill("24");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Saved", { exact: true })).toBeVisible();
  const [moved] = await owner<{ days: number }>(
    `SELECT min(extract(day FROM expires_at - now()))::int AS days FROM photo WHERE project_id = $1`,
    [keep.project],
  );
  // 10 days + 12 months: past the end of the shortest year of days.
  expect(moved?.days).toBeGreaterThan(365);

  // Shorter: the photos of more than a month ago would be due now, so it asks first, with their
  // number and a day no earlier than 14 days from now; «Cancel» keeps the term.
  await months.fill("1");
  await form.getByRole("button", { name: "Save" }).click();
  const confirm = form.getByRole("alertdialog", { name: "Shorten photo retention" });
  await expect(confirm).toContainText(
    /Photos will be kept 1 month after upload\. 2 photos will be deleted on .+\. Deleted photos cannot be restored\./,
  );
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(months).toHaveValue("1");
  await months.fill("24");
  await expect(form.getByRole("button", { name: "Save" })).toBeDisabled();

  // The home page after the longer term: no strip.
  await page.goto(home);
  await expect(page.getByRole("region", { name: "This month" })).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
  await signOut(page);

  // The observer of the client does not get the strip, at any step.
  await expireIn(keep.project, 10);
  await signIn(page, CLIENT, keep.passwords[CLIENT]);
  await expect(page).toHaveURL(new RegExp(`${home}$`));
  await expect(page.getByRole("region", { name: "This month" })).toBeVisible();
  await expect(strip(page)).toHaveCount(0);
});

test("S7-3: the worker deletes a photo past its term; the plate, the counts stay", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const { access_token: token } = await adminLogin(PA, keep.passwords[PA] ?? "");
  const [gone, kept] = keep.photos;
  const before = await cardPhotos(keep, token);
  const link = before.find((p) => p.id === gone)?.url ?? "";
  expect(link).not.toBe("");
  expect(await getStatus(link)).toBe(200);

  // Past its term: the next run of retention (every minute on this stack) deletes it.
  await expireIn(keep.project, -1, gone);
  await expect
    .poll(async () => (await cardPhotos(keep, token)).find((p) => p.id === gone)?.deleted_at, {
      timeout: 120_000,
      intervals: [2_000],
    })
    .not.toBeNull();
  // The file is gone from the bucket; the link signed before no longer gets it.
  expect(await getStatus(link)).toBe(404);
  const after = await cardPhotos(keep, token);
  expect(after.find((p) => p.id === gone)?.url).toBeNull();
  expect(after.find((p) => p.id === kept)).toMatchObject({ deleted_at: null });

  // The visit card: the plate in place of the deleted photo, the other one as it was.
  await signIn(page, PA, keep.passwords[PA]);
  await page.goto(`/projects/${keep.project}/visits/${keep.visit}`);
  const plate = page.getByText(/^Deleted by retention policy, \d{1,2} \w{3} \d{4}$/);
  await expect(plate).toHaveCount(1);
  await expect(page.getByRole("figure").locator("img")).toHaveCount(1);

  // The photo report: the same plate within a minute of the worker; the home page counts both.
  await page.goto(`/projects/${keep.project}`);
  await expect(page.getByRole("link", { name: /^Photos: 2(,|$)/ })).toBeVisible({
    timeout: 60_000,
  });
  // Deletion has started: no reminder any more.
  await expect(strip(page)).toHaveCount(0);
  await page.getByRole("link", { name: /^Photos: 2(,|$)/ }).click();
  const group = page.getByRole("region", { name: /^Visit at Keep shop on / });
  await expect(async () => {
    await page.reload();
    await expect(group.getByText(/^Deleted by retention policy, /)).toHaveCount(1, {
      timeout: 2_000,
    });
  }).toPass({ timeout: 60_000, intervals: [2_000] });
  await expect(group.getByRole("figure")).toHaveCount(2);
});
