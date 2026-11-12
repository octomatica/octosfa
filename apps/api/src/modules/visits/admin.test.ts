// Task 1.11, S1-A1, S1-6, S1-11: visits of a project over the admin API against Postgres and MinIO
// in containers — filters, pages, the card with answers by blocks and photo links, rights and
// isolation (checks in code and RLS alone).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import {
  B,
  mobileToken,
  OUTLET,
  PHOTO,
  seedVisits,
  storageKey,
  VISIT,
} from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import type { ProjectAccess } from "../projects/index.ts";
import {
  blockProductIds,
  cardTemplate,
  decodeCursor,
  encodeCursor,
  storedContext,
  visitTemplate,
} from "./admin.ts";
import { createS3PhotoStorage, DOWNLOAD_URL_TTL_SECONDS } from "./index.ts";

const API = SURFACES.admin.prefix;
const fixtures = resolve(import.meta.dirname, "../../../../../contracts/fixtures");
const SLICE1 = readFileSync(resolve(fixtures, "configs/slice1_visit.json"), "utf8");
const ANSWER_TYPES = readFileSync(resolve(fixtures, "configs/answer_types.json"), "utf8");
const JPEG = Buffer.from("bytes of a shelf photo");

/** Project admin of tenant B. */
const B_ADMIN = { id: "0c000000-0000-4000-8000-0000000000b2", email: "pa-b@example.test" };

/** Visits added to those of the visits fixture. */
const CARD = {
  /** Version 2 (a real template), finished with coordinates, one photo uploaded, one pending. */
  visit: "0e000000-0000-4000-8000-000000000010",
  uploaded: "0f000000-0000-4000-8000-000000000010",
  pending: "0f000000-0000-4000-8000-000000000011",
  /** By a user who is not a mobile member of the project (any more). */
  former: "0e000000-0000-4000-8000-000000000011",
  date: "2026-10-17",
};

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  await query(
    db.ownerUrl,
    `INSERT INTO "user" (id, email, name, password_hash)
     SELECT $1, $2, 'B admin', password_hash FROM "user" WHERE id = $3`,
    [B_ADMIN.id, B_ADMIN.email, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
     VALUES ($1, $2, $3, 'project_admin')`,
    [B.tenant, B.project, B_ADMIN.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 2, $3::jsonb, $4)`,
    [IDS.tenant, IDS.project, SLICE1, USERS.projectAdmin.id],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version, template_key,
                        status, started_at, finished_at, started_latitude, started_longitude,
                        started_accuracy_m, finished_latitude, finished_longitude,
                        finished_accuracy_m, local_date, device_time, received_at, content_hash)
     VALUES ($1, $2, $3, $4, $5, 2, 'slice1_visit', 'completed', '2026-10-17T07:00:00Z',
             '2026-10-17T07:25:00Z', 52.1, 21.2, 5, 52.2, 21.3, NULL, '2026-10-17',
             '2026-10-17T07:26:00Z', '2026-10-17T07:27:00Z', 'h-card'),
            ($6, $2, $3, $7, $5, 1, 'slice1_visit', 'completed', '2026-10-14T07:00:00Z',
             '2026-10-14T07:10:00Z', NULL, NULL, NULL, NULL, NULL, NULL, '2026-10-14',
             '2026-10-14T07:11:00Z', '2026-10-14T07:12:00Z', 'h-former')`,
    [
      CARD.visit,
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      OUTLET.a,
      CARD.former,
      USERS.observer.id,
    ],
  );
  const photo = (id: string, key: string, minute: number) => [
    id,
    key,
    storageKey(IDS.project, CARD.date, CARD.visit, id),
    `2026-10-17T07:${String(minute).padStart(2, "0")}:00Z`,
  ];
  for (const [id, key, storage, takenAt] of [
    photo(CARD.uploaded, "shelf_photo_before", 2),
    photo(CARD.pending, "shelf_photo_after", 20),
  ]) {
    await query(
      db.ownerUrl,
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key,
                          storage_key, taken_at, latitude, longitude, accuracy_m, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 52.1, 21.2, 4, 'camera')`,
      [id, IDS.tenant, IDS.project, CARD.visit, CARD.date, key, storage, takenAt],
    );
  }
  await query(
    db.ownerUrl,
    `UPDATE photo SET upload_status = 'uploaded', size_bytes = $2, sha256 = repeat('a', 64),
                      uploaded_at = '2026-10-17T08:00:00Z', expires_at = '2027-04-17T08:00:00Z'
     WHERE id = $1`,
    [CARD.uploaded, JPEG.length],
  );
  await query(
    db.ownerUrl,
    `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
     VALUES ($1, $2, $3, $4, 'shelf_photo_before', $5), ($1, $2, $3, $4, 'planogram_ok', 'true'),
            ($1, $2, $3, $4, 'pos_present', 'false'), ($1, $2, $3, $4, 'shelf_photo_after', $6)`,
    [
      IDS.tenant,
      IDS.project,
      CARD.visit,
      CARD.date,
      JSON.stringify([CARD.uploaded]),
      JSON.stringify([CARD.pending]),
    ],
  );
}

async function adminToken(h: Harness, email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${API}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

function get(h: Harness, token: string | undefined, path: string) {
  return h.app.inject({
    method: "GET",
    url: `${API}${path}`,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

const visitsOf = (project: string, query = "") => `/projects/${project}/visits${query}`;
const ids = (body: { visits: { id: string }[] }) => body.visits.map((v) => v.id);

let minio: Minio;
let h: Harness;
const tokens: Record<"platform" | "pa" | "observer" | "supervisor" | "paB", string> = {
  platform: "",
  pa: "",
  observer: "",
  supervisor: "",
  paB: "",
};

beforeAll(async () => {
  minio = await startMinio();
  await minio.client.send(
    new PutObjectCommand({
      Bucket: minio.config.bucket,
      Key: storageKey(IDS.project, CARD.date, CARD.visit, CARD.uploaded),
      Body: JPEG,
      ContentType: "image/jpeg",
    }),
  );
  // Storage checks signatures against real time: the API clock starts now.
  h = await harness(undefined, {
    seed,
    storage: createS3PhotoStorage(minio.config),
    start: new Date(),
  });
  tokens.platform = await adminToken(h, USERS.platformAdmin.email);
  tokens.pa = await adminToken(h, USERS.projectAdmin.email);
  tokens.observer = await adminToken(h, USERS.observer.email);
  tokens.supervisor = await adminToken(h, USERS.supervisor.email);
  tokens.paB = await adminToken(h, B_ADMIN.email);
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

describe("S1-A1: list", () => {
  test("visits of the project with outlet and author, newest local date first", async () => {
    const res = await get(h, tokens.pa, visitsOf(IDS.project));
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(ids(body)).toEqual([
      CARD.visit,
      VISIT.workerNextDay,
      VISIT.supervisor,
      VISIT.worker,
      CARD.former,
    ]);
    expect(body.next_cursor).toBeNull();
    expect(body.visits[0]).toEqual({
      id: CARD.visit,
      local_date: "2026-10-17",
      status: "completed",
      started_at: "2026-10-17T07:00:00.000Z",
      finished_at: "2026-10-17T07:25:00.000Z",
      start: { latitude: 52.1, longitude: 21.2, accuracy_m: 5 },
      finish: { latitude: 52.2, longitude: 21.3, accuracy_m: null },
      outlet: {
        id: OUTLET.a,
        external_code: "O-1",
        name: "Outlet",
        address: null,
        city: null,
        timezone: "Europe/Warsaw",
      },
      author: { id: USERS.fieldWorker.id, name: "fieldWorker" },
      // Slice 3 fields of a visit sent before slice 3 (task 3.6).
      planned: false,
      duration_seconds: null,
      duration_flag: null,
      outside_geofence: null,
      corrected_at: null,
    });
    expect(body.visits[2].author).toEqual({ id: USERS.supervisor.id, name: "supervisor" });
  });

  test("S1-6: a visit without coordinates has no start and finish", async () => {
    const body = (
      await get(h, tokens.pa, visitsOf(IDS.project, "?from=2026-10-14&to=2026-10-14"))
    ).json();
    expect(body.visits).toHaveLength(1);
    expect(body.visits[0]).toMatchObject({ id: CARD.former, start: null, finish: null });
  });

  test("an author who is no longer a mobile member is shown as a former member", async () => {
    const body = (await get(h, tokens.pa, visitsOf(IDS.project, "?to=2026-10-14"))).json();
    expect(body.visits[0].author).toEqual({ id: USERS.observer.id, name: "Former member" });
  });

  test("filters by local date range and author, together", async () => {
    const day = (
      await get(h, tokens.pa, visitsOf(IDS.project, "?from=2026-10-15&to=2026-10-15"))
    ).json();
    expect(ids(day)).toEqual([VISIT.supervisor, VISIT.worker]);
    const worker = (
      await get(h, tokens.pa, visitsOf(IDS.project, `?user_id=${USERS.fieldWorker.id}`))
    ).json();
    expect(ids(worker)).toEqual([CARD.visit, VISIT.workerNextDay, VISIT.worker]);
    const both = (
      await get(
        h,
        tokens.pa,
        visitsOf(IDS.project, `?from=2026-10-15&to=2026-10-16&user_id=${USERS.fieldWorker.id}`),
      )
    ).json();
    expect(ids(both)).toEqual([VISIT.workerNextDay, VISIT.worker]);
    const none = (await get(h, tokens.pa, visitsOf(IDS.project, "?from=2026-11-01"))).json();
    expect(none).toEqual({ visits: [], next_cursor: null });
  });

  test("pages follow next_cursor without gaps or repeats; the last page has no cursor", async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const q: string = cursor ? `?limit=2&cursor=${cursor}` : "?limit=2";
      const res = await get(h, tokens.pa, visitsOf(IDS.project, q));
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.visits.length).toBeLessThanOrEqual(2);
      seen.push(...ids(body));
      cursor = body.next_cursor;
      pages++;
    } while (cursor);
    expect(pages).toBe(3);
    expect(seen).toEqual([
      CARD.visit,
      VISIT.workerNextDay,
      VISIT.supervisor,
      VISIT.worker,
      CARD.former,
    ]);
  });

  test("an exactly full last page says there is nothing more", async () => {
    const body = (await get(h, tokens.pa, visitsOf(IDS.project, "?limit=5"))).json();
    expect(body.visits).toHaveLength(5);
    expect(body.next_cursor).toBeNull();
  });

  test("a cursor not given out by the API, a malformed date or user: 400", async () => {
    const bad = await get(h, tokens.pa, visitsOf(IDS.project, "?cursor=not-a-cursor"));
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toBe("querystring/cursor Not a cursor of this list");
    expect((await get(h, tokens.pa, visitsOf(IDS.project, "?from=17.10.2026"))).statusCode).toBe(
      400,
    );
    expect((await get(h, tokens.pa, visitsOf(IDS.project, "?user_id=me"))).statusCode).toBe(400);
    expect((await get(h, tokens.pa, visitsOf(IDS.project, "?limit=0"))).statusCode).toBe(400);
  });

  test("from after to: 400; the same day is a valid range", async () => {
    const res = await get(h, tokens.pa, visitsOf(IDS.project, "?from=2026-10-16&to=2026-10-15"));
    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe("querystring/to Must not be before from");
    const day = await get(h, tokens.pa, visitsOf(IDS.project, "?from=2026-10-16&to=2026-10-16"));
    expect(ids(day.json())).toEqual([VISIT.workerNextDay]);
  });
});

describe("S1-A1: card", () => {
  const card = (token: string, visit = CARD.visit, project = IDS.project) =>
    get(h, token, `${visitsOf(project)}/${visit}`);

  test("outlet, author, times, coordinates, the template's blocks and the answers", async () => {
    const res = await card(tokens.pa);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({
      id: CARD.visit,
      local_date: "2026-10-17",
      started_at: "2026-10-17T07:00:00.000Z",
      finished_at: "2026-10-17T07:25:00.000Z",
      start: { latitude: 52.1, longitude: 21.2, accuracy_m: 5 },
      finish: { latitude: 52.2, longitude: 21.3, accuracy_m: null },
      outlet: { external_code: "O-1", timezone: "Europe/Warsaw" },
      author: { name: "fieldWorker" },
      config_version: 2,
      revision: 1,
      device_time: "2026-10-17T07:26:00.000Z",
      received_at: "2026-10-17T07:27:00.000Z",
    });
    // The template the visit was filled by, not the first one of the version.
    expect(body.template.key).toBe("slice1_visit");
    expect(body.template.blocks.map((b: { key: string }) => b.key)).toEqual([
      "before",
      "checks",
      "promo",
      "after",
    ]);
    expect(body.template.blocks[1].questions[0]).toEqual({
      key: "display_ok",
      label: "Display in place?",
      type: "boolean",
    });
    expect(body.answers).toEqual(
      expect.arrayContaining([
        { question_key: "planogram_ok", product_id: null, value: true },
        { question_key: "pos_present", product_id: null, value: false },
        { question_key: "shelf_photo_before", product_id: null, value: [CARD.uploaded] },
      ]),
    );
    expect(body.answers).toHaveLength(4);
  });

  test("photos: an uploaded one with a presigned GET that serves the file, a pending one without", async () => {
    const before = Date.now();
    const { photos } = (await card(tokens.pa)).json();
    expect(photos.map((p: { id: string; status: string }) => [p.id, p.status])).toEqual([
      [CARD.uploaded, "uploaded"],
      [CARD.pending, "pending"],
    ]);
    const [uploaded, pending] = photos;
    expect(uploaded).toMatchObject({
      question_key: "shelf_photo_before",
      source: "camera",
      location: { latitude: 52.1, longitude: 21.2, accuracy_m: 4 },
      size_bytes: JPEG.length,
      uploaded_at: "2026-10-17T08:00:00.000Z",
    });
    const expires = Date.parse(uploaded.url_expires_at) - before;
    expect(expires).toBeGreaterThan((DOWNLOAD_URL_TTL_SECONDS - 60) * 1000);
    expect(expires).toBeLessThanOrEqual((DOWNLOAD_URL_TTL_SECONDS + 60) * 1000);
    const file = await fetch(uploaded.url);
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(JPEG);
    expect(pending).toMatchObject({ url: null, url_expires_at: null, uploaded_at: null });
  });

  test("the link signs only the photo's own key", async () => {
    const { photos } = (await card(tokens.pa)).json();
    const url = new URL(photos[0].url);
    expect(url.pathname).toBe(
      `/${minio.config.bucket}/${storageKey(IDS.project, CARD.date, CARD.visit, CARD.uploaded)}`,
    );
    url.pathname = url.pathname.replace(CARD.uploaded, CARD.pending);
    expect((await fetch(url)).status).toBe(403);
  });

  test("a version whose template cannot be read: the card without template", async () => {
    // Version 1 of the fixture is an empty document.
    const body = (await card(tokens.pa, VISIT.worker)).json();
    expect(body.template).toBeNull();
    expect(body.photos.map((p: { status: string }) => p.status)).toEqual(["pending", "pending"]);
    expect(body.answers).toHaveLength(2);
  });

  test("O-7: «order placed» — the orders made in the visit, by number; none — empty", async () => {
    expect((await card(tokens.pa)).json().orders).toEqual([]);
    const id = (n: number) => `0a3f0000-0000-4000-8000-${String(n).padStart(12, "0")}`;
    const owner = (text: string, params: unknown[] = []) => query(h.db.ownerUrl, text, params);
    const [T, P] = [IDS.tenant, IDS.project];
    await owner(
      `INSERT INTO price_list (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'PL', 'Base')`,
      [id(1), T, P],
    );
    await owner(
      `INSERT INTO warehouse (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'W', 'Main')`,
      [id(2), T, P],
    );
    await owner(
      `INSERT INTO counterparty (id, tenant_id, project_id, external_code, name) VALUES ($1, $2, $3, 'K', 'Shop Ltd')`,
      [id(3), T, P],
    );
    await owner(
      `INSERT INTO contract (id, tenant_id, project_id, external_code, name, outlet_id, counterparty_id, price_list_id, warehouse_id)
       VALUES ($1, $2, $3, 'C', 'Contract', $4, $5, $6, $7)`,
      [id(4), T, P, OUTLET.a, id(3), id(1), id(2)],
    );
    // Two orders of the visit, accepted in any order relative to it (O-7), and one without a visit.
    for (const [n, visit] of [
      [12, VISIT.worker],
      [5, VISIT.worker],
      [6, null],
    ] as const) {
      await owner(
        `INSERT INTO sales_order (id, tenant_id, project_id, number, user_id, outlet_id, visit_id,
           contract_id, warehouse_id, price_list_id, delivery_date, currency, line_count,
           total_quantity, total_sum, total_vat, total_weight_kg, content_hash, created_on_device_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, '2026-10-20', 'PLN', 1, 1, 10, 1, 0, 'h', now())`,
        [id(100 + n), T, P, n, USERS.fieldWorker.id, OUTLET.a, visit, id(4), id(2), id(1)],
      );
    }
    expect((await card(tokens.pa, VISIT.worker)).json().orders).toEqual([
      { id: id(105), number: 5 },
      { id: id(112), number: 12 },
    ]);
    expect((await card(tokens.observer, VISIT.worker)).json().orders).toHaveLength(2);
    expect((await card(tokens.pa)).json().orders).toEqual([]);
  });

  test("an unknown visit, a visit of another project, a malformed id: 404, 404, 400", async () => {
    expect((await card(tokens.pa, "0e000000-0000-4000-8000-0000000000ff")).statusCode).toBe(404);
    expect((await card(tokens.pa, VISIT.b)).statusCode).toBe(404);
    expect((await card(tokens.pa, "not-a-uuid")).statusCode).toBe(400);
  });
});

describe("authors of the filter", () => {
  test("field workers and supervisors of the project, by name", async () => {
    const res = await get(h, tokens.pa, `/projects/${IDS.project}/visit-authors`);
    expect(res.statusCode).toBe(200);
    expect(res.json().map((a: { name: string }) => a.name)).toEqual([
      "fieldWorker",
      "noPassword",
      "supervisor",
      "twoProjects",
    ]);
  });
});

describe("rights", () => {
  test("Platform admin and Project admin see the visits", async () => {
    for (const token of [tokens.platform, tokens.pa]) {
      expect((await get(h, token, visitsOf(IDS.project))).statusCode).toBe(200);
      expect((await get(h, token, `${visitsOf(IDS.project)}/${CARD.visit}`)).statusCode).toBe(200);
    }
  });

  test("observer reads the visits of the project, not the refused uploads (ADR-0074)", async () => {
    expect((await get(h, tokens.observer, visitsOf(IDS.project))).statusCode).toBe(200);
    const card = await get(h, tokens.observer, `${visitsOf(IDS.project)}/${CARD.visit}`);
    expect(card.statusCode).toBe(200);
    expect(card.json().id).toBe(CARD.visit);
    const res = await get(h, tokens.observer, `/projects/${IDS.project}/visit-rejections`);
    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe("Not available to this role");
  });

  test("a supervisor without a team sees only their own visits (task 4.5)", async () => {
    const res = await get(h, tokens.supervisor, visitsOf(IDS.project));
    expect(res.statusCode).toBe(200);
    expect(ids(res.json())).toEqual([VISIT.supervisor]);
    expect(
      (await get(h, tokens.supervisor, `${visitsOf(IDS.project)}/${CARD.visit}`)).statusCode,
    ).toBe(404);
  });

  test("without a token or with a mobile token: 401", async () => {
    expect((await get(h, undefined, visitsOf(IDS.project))).statusCode).toBe(401);
    const mobile = await mobileToken(h, USERS.fieldWorker.email);
    expect((await get(h, mobile, visitsOf(IDS.project))).statusCode).toBe(401);
  });
});

describe("S1-11: isolation", () => {
  test("Project admin of A: project B and a project of A they are not in — 404", async () => {
    for (const project of [B.project, IDS.otherProject]) {
      expect((await get(h, tokens.pa, visitsOf(project))).statusCode).toBe(404);
      expect((await get(h, tokens.pa, `${visitsOf(project)}/${VISIT.b}`)).statusCode).toBe(404);
      expect((await get(h, tokens.pa, `/projects/${project}/visit-authors`)).statusCode).toBe(404);
    }
  });

  test("Project admin of B sees only B's visit; A's visit under B's path is not found", async () => {
    const res = await get(h, tokens.paB, visitsOf(B.project));
    expect(ids(res.json())).toEqual([VISIT.b]);
    expect(res.json().visits[0].author.name).toBe("Worker B");
    expect((await get(h, tokens.paB, `${visitsOf(B.project)}/${CARD.visit}`)).statusCode).toBe(404);
    expect((await get(h, tokens.paB, visitsOf(IDS.project))).statusCode).toBe(404);
  });

  test("Platform admin reads any tenant under that tenant", async () => {
    const res = await get(h, tokens.platform, `${visitsOf(B.project)}/${VISIT.b}`);
    expect(res.statusCode).toBe(200);
    expect(
      res
        .json()
        .photos.map((p: { id: string }) => p.id)
        .sort(),
    ).toEqual([PHOTO.shared, PHOTO.onlyB].sort());
  });
});

describe("with the checks in code switched off, RLS alone hides other projects", () => {
  /** Grants the user's first membership role in any project, under that membership's tenant. */
  const letEverythingThrough: ProjectAccess = {
    canManageTenants: () => false,
    projectsOf: (user) => {
      const tenantId = user.memberships[0]?.tenantId;
      return tenantId ? { tenantId } : undefined;
    },
    tenantOfProject: (user) => user.memberships[0]?.tenantId,
    roleInProject: (user) => {
      const [m] = user.memberships;
      return m ? { tenantId: m.tenantId, role: m.role } : undefined;
    },
  };
  let open: Harness;
  let pa: string;
  beforeAll(async () => {
    open = await harness(undefined, { seed, access: letEverythingThrough });
    pa = await adminToken(open, USERS.projectAdmin.email);
  });
  afterAll(() => open?.close());

  test("project B under tenant A: no visits, the card of B's visit is not found", async () => {
    const res = await get(open, pa, visitsOf(B.project));
    expect(res.statusCode).toBe(200);
    expect(res.json().visits).toEqual([]);
    expect((await get(open, pa, `${visitsOf(B.project)}/${VISIT.b}`)).statusCode).toBe(404);
    expect((await get(open, pa, `/projects/${B.project}/visit-authors`)).json()).toEqual([]);
  });

  test("another project of tenant A: none of project A's visits", async () => {
    expect((await get(open, pa, visitsOf(IDS.otherProject))).json().visits).toEqual([]);
    expect((await get(open, pa, `${visitsOf(IDS.otherProject)}/${CARD.visit}`)).statusCode).toBe(
      404,
    );
  });

  test("without storage an uploaded photo has no link", async () => {
    const { photos } = (await get(open, pa, `${visitsOf(IDS.project)}/${CARD.visit}`)).json();
    expect(photos[0]).toMatchObject({ status: "uploaded", url: null, url_expires_at: null });
  });
});

describe("cursor and template (pure)", () => {
  test("a cursor survives the round trip; anything else is refused", () => {
    const c = {
      localDate: "2026-10-17",
      startedAt: new Date("2026-10-17T07:00:00.123Z"),
      id: CARD.visit,
    };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(decodeCursor("%%%")).toBeUndefined();
    expect(decodeCursor(Buffer.from("[1,2,3]").toString("base64url"))).toBeUndefined();
    expect(decodeCursor(Buffer.from("{").toString("base64url"))).toBeUndefined();
  });

  test("the template of the visit by its key, none for an unknown key or document", () => {
    const doc = JSON.parse(SLICE1);
    expect(visitTemplate(doc, "photo_check").template?.title).toBe("Photo check");
    expect(visitTemplate(doc, "photo_check").currency).toBe(doc.currency);
    expect(visitTemplate({}, "photo_check")).toEqual({ template: undefined, currency: undefined });
    expect(visitTemplate(doc, "missing").template).toBeUndefined();
  });

  test("2.14: rows of per_product blocks — the snapshot, then SKU answered outside it", () => {
    const { template } = visitTemplate(JSON.parse(ANSWER_TYPES), "per_sku");
    if (!template) throw new Error("all_types template");
    const sku = (n: number) => `0e000000-0000-4000-8000-0000000000c${n}`;
    const answered = [
      { questionKey: "shelf_price", productId: sku(3) },
      { questionKey: "on_shelf", productId: sku(1) },
      { questionKey: "store_open", productId: null },
      { questionKey: "unknown", productId: sku(4) },
    ];
    const context = {
      snapshots: [
        { block: "avail", products: [{ id: sku(1) }, { id: sku(2) }] },
        { block: "promo", products: [] },
      ],
    };
    expect(blockProductIds(template, context, answered)).toEqual(
      new Map([
        ["avail", [sku(1), sku(2), sku(3)]],
        ["promo", []],
        ["hyper_sku", []],
      ]),
    );
    // A SKU the catalog cannot describe is still a row; attributes come from the snapshot.
    const sent = storedContext({
      outlet: { chain: "Lidl" },
      snapshots: [{ block: "avail", products: [{ id: sku(1), attrs: { brand: "X" } }] }],
    });
    expect(sent?.outlet).toEqual({ chain: "Lidl" });
    const avail = cardTemplate(
      template,
      new Map([["avail", [sku(1), sku(3)]]]),
      new Map([[sku(1), { id: sku(1), externalCode: "C-1", name: "Cola" }]]),
      sent?.snapshots,
    ).blocks.find((b) => b.key === "avail");
    expect(avail?.products).toEqual([
      { id: sku(1), externalCode: "C-1", name: "Cola", attrs: { brand: "X" } },
      { id: sku(3), externalCode: "", name: "Unknown SKU", attrs: undefined },
    ]);
    expect(storedContext(null)).toBeUndefined();
    expect(storedContext({ snapshots: "broken" })).toBeUndefined();
    expect(storedContext({})).toEqual({ outlet: {}, snapshots: new Map() });
    // A visit without context: the rows are the SKU of the answers, in their order.
    for (const none of [null, undefined, { snapshots: "broken" }])
      expect(blockProductIds(template, none, answered)).toEqual(
        new Map([
          ["avail", [sku(3), sku(1)]],
          ["promo", []],
          ["hyper_sku", []],
        ]),
      );
  });
});
