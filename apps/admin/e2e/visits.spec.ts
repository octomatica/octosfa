// Acceptance of task 1.11 (docs/scenarios/slice-1.md): S1-A1 — the visit list filters by the local
// date of the outlet and by employee, the card shows the outlet, employee, start and end with
// coordinates, answers by blocks and photos uploaded or waiting for upload; S1-6 — a visit without
// coordinates is marked so. The visits arrive through the mobile API, as the app sends them, and
// one photo is uploaded to MinIO by its presigned link. Task 2.14 (docs/scenarios/slice-2.md):
// S2-A1 — the card of a visit with answers of all types and a per_product block. Task 3.6
// (docs/scenarios/slice-3.md): S3-4, S3-5 — the card of a cancelled visit with its reason and of a
// corrected one with its revision, after the reason and the correction window are set in the
// project settings.
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { expect, type Page, test } from "@playwright/test";
import pg from "pg";
import { goToSection, openSection, projectMenu } from "./api";
import { API_URL, MINIO_HOST, MINIO_PORT, PASSWORD, USERS } from "./env";

const ADMIN_API = `${API_URL}/api/admin/v1`;
const MOBILE_API = `${API_URL}/api/mobile/v1`;

const OUTLET_CODE = "VISIT-001";

/** A template of slice 1; keys of its own, so that earlier specs' versions do not clash. */
const DOCUMENT = {
  schema_version: 1,
  config_version: 1,
  published_at: "2026-10-18T09:00:00Z",
  currency: "EUR",
  templates: [
    {
      key: "e2e_merch",
      title: "Merchandising visit",
      allow_unplanned: true,
      blocks: [
        {
          key: "shelf",
          title: "Shelf",
          required: true,
          repeat: { mode: "single" },
          questions: [
            {
              key: "e2e_shelf_photo",
              type: "photo",
              label: "Shelf photo",
              required: true,
              min_count: 1,
              max_count: 2,
            },
          ],
        },
        {
          key: "checks",
          title: "Checks",
          required: true,
          repeat: { mode: "single" },
          questions: [
            {
              key: "e2e_planogram_ok",
              type: "boolean",
              label: "Planogram compliant?",
              required: true,
            },
            { key: "e2e_pos_present", type: "boolean", label: "POS materials present?" },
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

interface Seeded {
  withCoordinates: string;
  withoutCoordinates: string;
}

/**
 * Publishes the template and imports an outlet as the Project admin, then sends two visits as the
 * field worker over the mobile API and uploads the first photo of the first one.
 */
async function seed(jpeg: Buffer): Promise<Seeded> {
  const admin = await call<{
    access_token: string;
    user: { memberships: { project_id: string }[] };
  }>(`${ADMIN_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.projectAdmin, password: PASSWORD }),
  });
  const project = admin.user.memberships[0]?.project_id ?? "";
  const token = admin.access_token;
  // Upload into the draft at the revision it has now, then publish it (ADR-0028).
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
  const csv = `external_code,name,address,city,latitude,longitude,timezone\n${OUTLET_CODE},Visit shop,1 Market sq,Warsaw,52.2297,21.0122,Europe/Warsaw\n`;
  await call(`${ADMIN_API}/projects/${project}/outlets/import`, {
    method: "POST",
    token,
    body: JSON.stringify({ format: "csv", content_base64: Buffer.from(csv).toString("base64") }),
  });
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=${OUTLET_CODE}`,
    { token },
  );
  const outletId = outlets.outlets[0]?.id ?? "";

  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: USERS.fieldWorker,
      password: PASSWORD,
      device: {
        device_id: "e2e-visits-device",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.1.0",
      },
    }),
  });
  const worker = mobile.access_token;
  const send = (id: string, body: object) =>
    call(`${MOBILE_API}/projects/${project}/visits/${id}`, {
      method: "PUT",
      token: worker,
      headers: { "x-device-time": new Date().toISOString() },
      body: JSON.stringify({
        outlet_id: outletId,
        config_version: published.version,
        template_key: "e2e_merch",
        revision: 1,
        ...body,
      }),
    });

  // 06:30Z is 08:30 in Warsaw: local date 2026-10-16.
  const first = { visit: randomUUID(), uploaded: randomUUID(), pending: randomUUID() };
  await send(first.visit, {
    started_at: "2026-10-16T06:30:00Z",
    finished_at: "2026-10-16T06:52:00Z",
    start: { latitude: 52.22971, longitude: 21.01221, accuracy_m: 7 },
    finish: { latitude: 52.22975, longitude: 21.01225, accuracy_m: 12 },
    answers: [
      { key: "e2e_shelf_photo", value: [first.uploaded, first.pending] },
      { key: "e2e_planogram_ok", value: true },
      { key: "e2e_pos_present", value: false },
    ],
    photos: [first.uploaded, first.pending].map((id, i) => ({
      id,
      question_key: "e2e_shelf_photo",
      taken_at: `2026-10-16T06:3${i + 1}:00Z`,
      source: "camera",
    })),
  });
  // S1-6: GPS did not answer — no coordinates at the start or the end. Local date 2026-10-15.
  const second = { visit: randomUUID(), photo: randomUUID() };
  await send(second.visit, {
    started_at: "2026-10-15T07:00:00Z",
    finished_at: "2026-10-15T07:15:00Z",
    answers: [
      { key: "e2e_shelf_photo", value: [second.photo] },
      { key: "e2e_planogram_ok", value: false },
    ],
    photos: [
      {
        id: second.photo,
        question_key: "e2e_shelf_photo",
        taken_at: "2026-10-15T07:05:00Z",
        source: "camera",
      },
    ],
  });

  const photoUrl = (id: string, step: string) =>
    `${MOBILE_API}/projects/${project}/photos/${id}/${step}`;
  const link = await call<{ url: string; headers: Record<string, string> }>(
    photoUrl(first.uploaded, "upload-url"),
    { method: "POST", token: worker },
  );
  expect(await putPhoto(link, jpeg)).toBe(200);
  await call(photoUrl(first.uploaded, "complete"), {
    method: "POST",
    token: worker,
    body: JSON.stringify({
      size_bytes: jpeg.length,
      sha256: createHash("sha256").update(jpeg).digest("hex"),
    }),
  });
  return { withCoordinates: first.visit, withoutCoordinates: second.visit };
}

/** A real JPEG, drawn by the browser. */
async function jpegOf(page: Page): Promise<Buffer> {
  const dataUrl = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 24;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#2a7";
      ctx.fillRect(0, 0, 32, 24);
    }
    return canvas.toDataURL("image/jpeg", 0.9);
  });
  return Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("S1-A1, S1-6: visits sent by the mobile API are listed, filtered and open as cards", async ({
  page,
}) => {
  await page.goto("/login");
  const seeded = await seed(await jpegOf(page));

  await signIn(page, USERS.projectAdmin);
  await openSection(page, "Acme Retail", "Visits");
  await expect(page.getByRole("heading", { name: "Visits: Acme Retail" })).toBeVisible();

  const grid = page.getByRole("region", { name: "Visits" });
  // Relative locators: `filter({ has })` below looks for them inside a row.
  const first = page.getByRole("link", { name: `Open visit at ${OUTLET_CODE} on 2026-10-16` });
  const second = page.getByRole("link", { name: `Open visit at ${OUTLET_CODE} on 2026-10-15` });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  const firstRow = grid.getByRole("row").filter({ has: first });
  await expect(firstRow).toContainText("08:30");
  await expect(firstRow).toContainText("08:52");
  await expect(firstRow).toContainText(USERS.fieldWorker);
  await expect(firstRow).toContainText("52.22971, 21.01221 (±7 m)");
  await expect(grid.getByRole("row").filter({ has: second })).toContainText("No coordinates");

  // Local date of the outlet: only the visit of 16 October.
  await page.getByLabel("From").fill("2026-10-16");
  await page.getByLabel("To").fill("2026-10-16");
  await expect(second).toBeHidden();
  await expect(first).toBeVisible();
  await page.getByLabel("From").fill("2026-10-17");
  await page.getByLabel("To").fill("2026-10-17");
  await expect(page.getByText("No visits match.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await page.getByLabel("Employee").selectOption({ label: USERS.fieldWorker });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();

  await first.click();
  await expect(page).toHaveURL(new RegExp(`/visits/${seeded.withCoordinates}$`));
  await expect(
    page.getByRole("heading", { name: `Visit: ${OUTLET_CODE} · Visit shop` }),
  ).toBeVisible();
  const details = page.getByLabel("Visit details");
  await expect(details).toContainText("1 Market sq, Warsaw");
  await expect(details).toContainText(USERS.fieldWorker);
  await expect(details).toContainText("16 Oct 2026, 08:30 (Europe/Warsaw)");
  await expect(details).toContainText("16 Oct 2026, 08:52 (Europe/Warsaw)");
  await expect(details).toContainText("52.22971, 21.01221 (±7 m)");
  await expect(details).toContainText("52.22975, 21.01225 (±12 m)");
  await expect(details).toContainText("Merchandising visit, config version");

  const checks = page.getByRole("list", { name: "Checks" });
  await expect(checks.getByRole("listitem")).toHaveText([
    "Planogram compliant?Yes",
    "POS materials present?No",
  ]);
  const shelf = page.getByRole("list", { name: "Shelf" });
  const uploaded = shelf.getByRole("figure", { name: "Photo Shelf photo 1" });
  const pending = shelf.getByRole("figure", { name: "Photo Shelf photo 2" });
  await expect(uploaded).toContainText("Uploaded");
  await expect(pending).toContainText("Waiting for upload");
  // The presigned GET serves the file to the browser.
  const image = uploaded.getByRole("img", { name: "Shelf photo 1" });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBe(32);
  await expect(pending.getByRole("img")).toHaveCount(0);

  await page.getByRole("link", { name: "← Visits" }).click();
  await second.click();
  await expect(page).toHaveURL(new RegExp(`/visits/${seeded.withoutCoordinates}$`));
  const noGps = page.getByLabel("Visit details");
  // Start, finish and the distance to the outlet (task 3.6).
  await expect(noGps.getByText("No coordinates")).toHaveCount(3);
  await expect(page.getByRole("list", { name: "Checks" }).getByRole("listitem")).toHaveText([
    "Planogram compliant?No",
    "POS materials present?—",
  ]);
});

test("S1-11: the observer reads the visits (5.11); a supervisor none of another project", async ({
  page,
}) => {
  const login = async (email: string) => {
    const res = await fetch(`${ADMIN_API}/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD }),
    });
    return (await res.json()) as {
      access_token: string;
      user: { memberships: { project_id: string }[] };
    };
  };
  const retail = (await login(USERS.projectAdmin)).user.memberships[0]?.project_id;
  const supervisor = await login(USERS.supervisor);
  const observer = await login(USERS.observer);
  const audit = supervisor.user.memberships[0]?.project_id;
  const status = async (token: string, project: string | undefined) =>
    (
      await fetch(`${ADMIN_API}/projects/${project}/visits`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status;
  // A supervisor sees the visits of their team (task 4.5, visits-supervisor.spec.ts).
  expect(await status(supervisor.access_token, audit)).toBe(200);
  expect(await status(supervisor.access_token, retail)).toBe(404);
  expect(await status(observer.access_token, retail)).toBe(200);
  expect(await status(observer.access_token, audit)).toBe(404);

  await signIn(page, USERS.observer);
  // One project: the home page first (S5-1), «Projects» of the header — the list.
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  await expect(projectMenu(page).getByRole("link", { name: "Visits" })).toBeVisible();
  await expect(projectMenu(page).getByRole("link", { name: "Rejected uploads" })).toHaveCount(0);
  await page.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Acme Retail", exact: true })).toBeVisible();
});

/** A template with every question type and a per_product block (S2-A1). */
const ALL_TYPES = {
  key: "e2e_all_types",
  title: "All types visit",
  allow_unplanned: true,
  blocks: [
    {
      key: "general",
      title: "General",
      repeat: { mode: "single" },
      questions: [
        { key: "e2e_open", type: "boolean", label: "Store open?" },
        { key: "e2e_count", type: "number", label: "Shelves", integer: true, unit: "pcs" },
        { key: "e2e_price", type: "money", label: "Promo price" },
        { key: "e2e_note", type: "text", label: "Note" },
        {
          key: "e2e_reason",
          type: "select",
          label: "Visit reason",
          options: [
            { key: "plan", label: "Planned" },
            { key: "call", label: "Called by store" },
          ],
        },
        {
          key: "e2e_pos",
          type: "multiselect",
          label: "POS materials",
          options: [
            { key: "wobbler", label: "Wobbler" },
            { key: "stopper", label: "Shelf stopper" },
          ],
        },
        { key: "e2e_expiry", type: "date", label: "Nearest expiry" },
        { key: "e2e_promo", type: "daterange", label: "Promo period" },
      ],
    },
    {
      key: "e2e_sku",
      title: "Availability",
      repeat: { mode: "per_product", product_list: "e2e_core" },
      questions: [
        { key: "e2e_on_shelf", type: "boolean", label: "On shelf?" },
        { key: "e2e_sku_price", type: "money", label: "Shelf price" },
        { key: "e2e_sku_photo", type: "photo", label: "Shelf", allow_gallery: true },
      ],
    },
  ],
};

/**
 * Writes the next config version of the project straight into the table, without the project
 * catalog the publication checks need (the list `e2e_core`). The API reads published versions as
 * they are, whatever wrote them.
 */
async function publishDirectly(project: string): Promise<number> {
  const client = new pg.Client({ connectionString: process.env.E2E_OWNER_DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ next: number }>(
      "SELECT coalesce(max(version), 0) + 1 AS next FROM config_version WHERE project_id = $1",
      [project],
    );
    const version = rows[0]?.next ?? 1;
    const document = { ...DOCUMENT, config_version: version, templates: [ALL_TYPES] };
    await client.query(
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       SELECT p.tenant_id, p.id, $2, $3::jsonb, u.id FROM project p, "user" u
       WHERE p.id = $1 AND u.email = $4`,
      [project, version, JSON.stringify(document), USERS.projectAdmin],
    );
    return version;
  } finally {
    await client.end();
  }
}

test("S2-A1: the card shows answers of all types, SKU answers as a table, a gallery photo marked", async ({
  page,
}) => {
  const admin = await call<{
    access_token: string;
    user: { memberships: { project_id: string }[] };
  }>(`${ADMIN_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.projectAdmin, password: PASSWORD }),
  });
  const project = admin.user.memberships[0]?.project_id ?? "";
  const token = admin.access_token;
  const csv = "external_code,name,brand\nE2E-COLA,Cola 0.5 l,X\nE2E-WATER,Water 1 l,Y\n";
  await call(`${ADMIN_API}/projects/${project}/products/import`, {
    method: "POST",
    token,
    body: JSON.stringify({ format: "csv", content_base64: Buffer.from(csv).toString("base64") }),
  });
  const sku = async (code: string) =>
    (
      await call<{ products: { id: string; external_code: string }[] }>(
        `${ADMIN_API}/projects/${project}/products?search=${code}`,
        { token },
      )
    ).products.find((p) => p.external_code === code)?.id ?? "";
  const cola = await sku("E2E-COLA");
  const water = await sku("E2E-WATER");
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=${OUTLET_CODE}`,
    { token },
  );
  const version = await publishDirectly(project);

  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: USERS.fieldWorker,
      password: PASSWORD,
      device: {
        device_id: "e2e-visits-device",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.1.0",
      },
    }),
  });
  const visit = randomUUID();
  const photo = randomUUID();
  await call(`${MOBILE_API}/projects/${project}/visits/${visit}`, {
    method: "PUT",
    token: mobile.access_token,
    headers: { "x-device-time": new Date().toISOString() },
    body: JSON.stringify({
      outlet_id: outlets.outlets[0]?.id,
      config_version: version,
      template_key: ALL_TYPES.key,
      revision: 1,
      // 08:00 in Warsaw.
      started_at: "2026-10-19T06:00:00Z",
      finished_at: "2026-10-19T06:20:00Z",
      answers: [
        { key: "e2e_open", value: true },
        { key: "e2e_count", value: 4 },
        { key: "e2e_price", value: "12.50" },
        { key: "e2e_note", value: "Shelf refilled" },
        { key: "e2e_reason", value: "call" },
        { key: "e2e_pos", value: ["stopper", "wobbler"] },
        { key: "e2e_expiry", value: "2026-12-31" },
        { key: "e2e_promo", value: { from: "2026-10-01", to: "2026-10-31" } },
        { key: "e2e_on_shelf", product: cola, value: true },
        { key: "e2e_sku_price", product: cola, value: "3.49" },
        { key: "e2e_sku_photo", product: cola, value: [photo] },
        { key: "e2e_on_shelf", product: water, value: false },
      ],
      // From the gallery: taken the evening before, without coordinates (ADR-0027 п. 6).
      photos: [
        {
          id: photo,
          question_key: "e2e_sku_photo",
          taken_at: "2026-10-18T17:30:00Z",
          source: "gallery",
        },
      ],
      context: {
        outlet: { city: "Warsaw" },
        snapshots: [
          {
            block: "e2e_sku",
            products: [{ id: cola, attrs: { brand: "X" } }, { id: water }],
          },
        ],
      },
    }),
  });

  await signIn(page, USERS.projectAdmin);
  await openSection(page, "Acme Retail", "Visits");
  await page.getByRole("link", { name: `Open visit at ${OUTLET_CODE} on 2026-10-19` }).click();
  await expect(page).toHaveURL(new RegExp(`/visits/${visit}$`));
  await expect(
    page.getByRole("heading", { name: `Visit: ${OUTLET_CODE} · Visit shop` }),
  ).toBeVisible();
  await expect(page.getByLabel("Visit details")).toContainText(
    `All types visit, config version ${version}`,
  );
  await expect(page.getByRole("list", { name: "General" }).getByRole("listitem")).toHaveText([
    "Store open?Yes",
    "Shelves4 pcs",
    "Promo price12.50 EUR",
    "NoteShelf refilled",
    "Visit reasonCalled by store",
    "POS materialsShelf stopper, Wobbler",
    "Nearest expiry31 Dec 2026",
    "Promo periodFrom 1 Oct 2026 to 31 Oct 2026",
  ]);

  const table = page.getByRole("table", { name: "Availability" });
  await expect(table.getByRole("columnheader")).toHaveText([
    "SKU",
    "On shelf?",
    "Shelf price",
    "Shelf",
  ]);
  // ADR-0027: what the app evaluated conditions by.
  await expect(page.getByLabel("Visit details")).toContainText(
    "Outlet attributes at startcity: Warsaw",
  );
  await expect(table.getByRole("rowheader")).toHaveText([
    "E2E-COLA · Cola 0.5 lbrand: X",
    "E2E-WATER · Water 1 l",
  ]);
  const row = (code: string) =>
    table.getByRole("row").filter({ has: page.getByRole("rowheader", { name: new RegExp(code) }) });
  await expect(row("E2E-WATER").getByRole("cell")).toHaveText(["No", "—", "No photos"]);
  await expect(row("E2E-COLA").getByRole("cell").nth(0)).toHaveText("Yes");
  await expect(row("E2E-COLA").getByRole("cell").nth(1)).toHaveText("3.49 EUR");
  const shot = row("E2E-COLA").getByRole("figure", { name: "Photo Shelf E2E-COLA 1" });
  await expect(shot).toContainText("Waiting for upload");
  await expect(shot).toContainText("From gallery, taken 18 Oct 2026, 19:30");
});

test("S3-4, S3-5: a reason and the correction window from the settings, then the cards of a cancelled and a corrected visit", async ({
  page,
}) => {
  await signIn(page, USERS.projectAdmin);
  await openSection(page, "Acme Retail", "Settings");
  // A window past midnight: the correction below is accepted even if the run straddles it.
  await page.getByLabel("Correction window").selectOption({ label: "Until 03:00 the next day" });
  // The settings «Reports» (5.7) have a Save of their own.
  const times = page.getByRole("form", { name: "Corrections and reminder" });
  await times.getByRole("button", { name: "Save" }).click();
  await expect(times.getByText("Saved")).toBeVisible();
  await page.getByLabel("New reason").fill("No stock on shelf");
  await expect(page.getByLabel("Key", { exact: true })).toHaveValue("no_stock_on_shelf");
  await page.getByRole("button", { name: "Add reason" }).click();
  const reasons = page.getByRole("list", { name: "Cancellation reasons" });
  await expect(reasons.getByRole("listitem", { name: "No stock on shelf" })).toBeVisible();

  // The field worker cancels one visit and corrects another (ADR-0040), over the mobile API.
  const admin = await call<{
    access_token: string;
    user: { memberships: { project_id: string }[] };
  }>(`${ADMIN_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({ email: USERS.projectAdmin, password: PASSWORD }),
  });
  const project = admin.user.memberships[0]?.project_id ?? "";
  const draftUrl = `${ADMIN_API}/projects/${project}/config-draft`;
  const draft = await call<{ revision: number }>(draftUrl, { token: admin.access_token });
  const saved = await call<{ revision: number }>(draftUrl, {
    method: "PUT",
    token: admin.access_token,
    body: JSON.stringify({ revision: draft.revision, document: DOCUMENT }),
  });
  const { version } = await call<{ version: number }>(`${draftUrl}/publish`, {
    method: "POST",
    token: admin.access_token,
    body: JSON.stringify({ revision: saved.revision }),
  });
  const outlets = await call<{ outlets: { id: string }[] }>(
    `${ADMIN_API}/projects/${project}/outlets?search=${OUTLET_CODE}`,
    { token: admin.access_token },
  );
  const mobile = await call<{ access_token: string }>(`${MOBILE_API}/auth/login`, {
    method: "POST",
    body: JSON.stringify({
      email: USERS.fieldWorker,
      password: PASSWORD,
      device: {
        device_id: "e2e-visits-v2-device",
        model: "Pixel 8",
        os_version: "Android 15",
        app_version: "0.1.0",
      },
    }),
  });
  const send = (id: string, body: object) =>
    call(`${MOBILE_API}/projects/${project}/visits/${id}`, {
      method: "PUT",
      token: mobile.access_token,
      headers: { "x-device-time": new Date().toISOString() },
      body: JSON.stringify({
        outlet_id: outlets.outlets[0]?.id,
        config_version: version,
        template_key: "e2e_merch",
        ...body,
      }),
    });
  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  // About 330 m north of the outlet (52.2297, 21.0122): outside the default 150 m geofence.
  const start = { latitude: 52.2327, longitude: 21.0122, accuracy_m: 9 };

  const cancelled = randomUUID();
  await send(cancelled, {
    revision: 1,
    status: "cancelled",
    started_at: minutesAgo(10),
    start,
    answers: [],
    photos: [],
    cancel_reason: "no_stock_on_shelf",
    cancel_comment: "Shelf empty, nothing to check",
    cancelled_at: minutesAgo(8),
    duration_seconds: 120,
  });

  const corrected = { visit: randomUUID(), photo: randomUUID() };
  const finished = {
    started_at: minutesAgo(30),
    finished_at: minutesAgo(20),
    start,
    duration_seconds: 600,
    photos: [
      {
        id: corrected.photo,
        question_key: "e2e_shelf_photo",
        taken_at: minutesAgo(25),
        source: "camera",
      },
    ],
  };
  const answers = (planogram: boolean) => [
    { key: "e2e_shelf_photo", value: [corrected.photo] },
    { key: "e2e_planogram_ok", value: planogram },
  ];
  await send(corrected.visit, { ...finished, revision: 1, answers: answers(false) });
  await send(corrected.visit, {
    ...finished,
    revision: 2,
    corrected_at: minutesAgo(1),
    answers: answers(true),
  });

  // S3-4: the cancelled visit, found by the status filter, with its reason.
  await goToSection(page, "Visits");
  await page.getByLabel("Status").selectOption("cancelled");
  const grid = page.getByRole("region", { name: "Visits" });
  await expect(grid.getByRole("row").filter({ hasText: "Cancelled" })).toHaveCount(1);
  const cancelledRow = grid.getByRole("row").filter({ hasText: "Cancelled" });
  await expect(cancelledRow).toContainText("Outside");
  await expect(cancelledRow).toContainText("2 min");
  await cancelledRow.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/visits/${cancelled}$`));
  const details = page.getByLabel("Visit details");
  await expect(details).toContainText("StatusCancelled");
  await expect(details).toContainText("Cancellation reasonNo stock on shelf");
  await expect(details).toContainText("CommentShelf empty, nothing to check");
  await expect(details).toContainText("from the outlet, outside the geofence");
  await expect(
    page.getByText("The visit was cancelled before it was finished: it has no answers or photos."),
  ).toBeVisible();

  // S3-5: the corrected visit shows revision 2, «corrected» and the new answer.
  await page.getByRole("link", { name: "← Visits" }).click();
  await page.getByLabel("Status").selectOption("completed");
  const correctedRow = grid.getByRole("row").filter({ hasText: "Completed, corrected" });
  await expect(correctedRow).toHaveCount(1);
  await expect(correctedRow).toContainText("10 min");
  await correctedRow.getByRole("link").click();
  await expect(page).toHaveURL(new RegExp(`/visits/${corrected.visit}$`));
  await expect(details).toContainText("StatusCompleted, corrected");
  await expect(details).toContainText(
    /Revision2, corrected \d+ \w+ \d{4}, \d\d:\d\d \(Europe\/Warsaw\)/,
  );
  await expect(page.getByRole("list", { name: "Checks" }).getByRole("listitem")).toHaveText([
    "Planogram compliant?Yes",
    "POS materials present?—",
  ]);
});
