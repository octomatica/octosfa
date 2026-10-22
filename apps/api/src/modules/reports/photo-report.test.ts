// The photo report (task 5.6, S5-5, ADR-0067 п. 5) over known mart rows: order and grouping by
// visit, pages by cursor, filters, thumbnail or original, the supervisor's subtree, refusals and
// the first page on the demo volume within a second.
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { SURFACES } from "../../app.ts";
import type { PhotoStorage } from "../visits/index.ts";
import { decodePhotoCursor, encodePhotoCursor, thumbKey } from "./photos.ts";

const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const T = IDS.tenant;
const W = USERS.fieldWorker.id;
const X = USERS.twoProjects.id;
const S = USERS.supervisor.id;

const O1 = "0e000000-0000-4000-8000-000000000001";
const O2 = "0e000000-0000-4000-8000-000000000002";
const P1 = "0f000000-0000-4000-8000-000000000001";
const V1 = "1a000000-0000-4000-8000-000000000001";
const V2 = "1a000000-0000-4000-8000-000000000002";
const V3 = "1a000000-0000-4000-8000-000000000003";
const V4 = "1a000000-0000-4000-8000-000000000004";
const F = (n: number) => `2a000000-0000-4000-8000-00000000000${n}`;
const TASK = "3a000000-0000-4000-8000-000000000001";

/** Links are signed locally; a fake keeps them readable. */
const storage: PhotoStorage = {
  uploadUrl: async () => {
    throw new Error("not used");
  },
  putObject: async () => {},
  objectSize: async () => undefined,
  deleteObject: async () => {},
  downloadUrl: async (key, now) => ({
    url: `https://files.test/${key}`,
    expiresAt: new Date(now.getTime() + 900_000),
  }),
};

const key = (visit: string, photo: string) => `${P}/2026/10/${visit}/${photo}.jpg`;

async function seed(db: TestDatabase) {
  const owner = (text: string, params: unknown[] = []) => query(db.ownerUrl, text, params);
  const document = JSON.parse(
    readFileSync(new URL("../../../../../demo/visit-template.json", import.meta.url), "utf8"),
  );
  await owner(
    `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
     VALUES ($1, $2, 1, $3::jsonb, $4)`,
    [T, P, JSON.stringify({ ...document, config_version: 1 }), USERS.projectAdmin.id],
  );
  await owner(
    `UPDATE project SET current_config_version_id = (SELECT id FROM config_version WHERE project_id = $1) WHERE id = $1`,
    [P],
  );
  await owner(
    "UPDATE project_membership SET supervisor_id = $1 WHERE project_id = $2 AND user_id = $3",
    [S, P, W],
  );
  for (const [user, name] of [
    [W, "Anna"],
    [X, "Boris"],
  ] as const) {
    await owner(
      `INSERT INTO rpt.dim_user (tenant_id, project_id, user_id, name, role) VALUES ($1, $2, $3, $4, 'field_worker')`,
      [T, P, user, name],
    );
  }
  await owner(
    `INSERT INTO rpt.dim_outlet (tenant_id, project_id, outlet_id, external_code, name, address, chain, timezone, active)
     VALUES ($1, $2, $3, 'O1', 'Shop One', 'Main 1', 'Zabka', 'Europe/Warsaw', true),
            ($1, $2, $4, 'O2', 'Shop Two', NULL, 'Biedronka', 'Europe/Warsaw', true)`,
    [T, P, O1, O2],
  );
  await owner(
    `INSERT INTO rpt.dim_product (tenant_id, project_id, product_id, external_code, name, active)
     VALUES ($1, $2, $3, 'P1', 'Cola', true)`,
    [T, P, P1],
  );
  const visit = (id: string, user: string, outlet: string, date: string, start: string) =>
    owner(
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
         config_version, template_key, status, started_at, finished_at, revision, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, 1, 'merch_visit', 'completed', $7, $7, 1, $7)`,
      [T, P, id, date, user, outlet, start],
    );
  // V1 and V2 the same day: V2 started later, so it comes first.
  await visit(V1, W, O1, "2026-10-14", "2026-10-14T07:00:00.123456Z");
  await visit(V2, X, O2, "2026-10-14", "2026-10-14T09:00:00Z");
  await visit(V3, W, O1, "2026-10-12", "2026-10-12T08:00:00Z");
  await visit(V4, W, O1, "2026-10-01", "2026-10-01T08:00:00Z");
  const photo = (
    id: string,
    visitId: string,
    user: string,
    outlet: string,
    date: string,
    taken: string,
    extra: {
      question?: string | null;
      task?: string;
      product?: string;
      gallery?: boolean;
      old?: boolean;
      thumb?: boolean;
      deleted?: boolean;
    } = {},
  ) =>
    owner(
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id, outlet_id,
         question_key, task_id, product_id, source, taken_at, old_photo, storage_key, uploaded_at,
         thumb_at, deleted_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $12, $15, $16)`,
      [
        T,
        P,
        id,
        visitId,
        date,
        user,
        outlet,
        extra.task ? null : (extra.question ?? "shelf_photo_before"),
        extra.task ?? null,
        extra.product ?? null,
        extra.gallery ? "gallery" : "camera",
        taken,
        extra.old ?? false,
        key(visitId, id),
        extra.thumb ? taken : null,
        extra.deleted ? "2026-10-15T00:00:00Z" : null,
      ],
    );
  // V1: «after» taken before «before» is listed by time; V2: per SKU, from the gallery, old.
  await photo(F(1), V1, W, O1, "2026-10-14", "2026-10-14T07:30:00Z", {
    question: "shelf_photo_after",
  });
  await photo(F(2), V1, W, O1, "2026-10-14", "2026-10-14T07:05:00Z", { thumb: true });
  await photo(F(3), V2, X, O2, "2026-10-14", "2026-10-10T07:05:00Z", {
    question: "pos_photo",
    product: P1,
    gallery: true,
    old: true,
    thumb: true,
  });
  await photo(F(4), V3, W, O1, "2026-10-12", "2026-10-12T08:10:00Z", { task: TASK });
  await photo(F(5), V3, W, O1, "2026-10-12", "2026-10-12T08:20:00Z", { deleted: true });
  await photo(F(6), V4, W, O1, "2026-10-01", "2026-10-01T08:10:00Z");
}

let h: Harness;
const tokens = { admin: "", platform: "", supervisor: "", observer: "" };

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

beforeAll(async () => {
  h = await harness(undefined, { seed, storage, start: new Date("2026-10-15T10:00:00Z") });
  tokens.admin = await adminToken(USERS.projectAdmin.email);
  tokens.platform = await adminToken(USERS.platformAdmin.email);
  tokens.supervisor = await adminToken(USERS.supervisor.email);
  tokens.observer = await adminToken(USERS.observer.email);
});

afterAll(async () => {
  await h?.close();
});

type Page = {
  visits: {
    visit_id: string;
    visit_date: string;
    user: { id: string; name: string | null };
    outlet: { id: string; name: string | null; chain: string | null };
    photos: {
      id: string;
      question_key: string | null;
      question_label: string | null;
      task_id: string | null;
      product: { id: string; name: string | null } | null;
      source: string;
      old_photo: boolean;
      deleted_at: string | null;
      thumb_url: string | null;
      url: string | null;
      url_expires_at: string | null;
    }[];
  }[];
  next_cursor: string | null;
};

function feed(params: Record<string, string | number>, token = tokens.admin, project = P) {
  const search = new URLSearchParams(
    Object.entries({ from: "2026-10-01", to: "2026-10-31", ...params }).map(
      ([k, v]): [string, string] => [k, String(v)],
    ),
  );
  return h.app.inject({
    method: "GET",
    url: `${ADMIN}/projects/${project}/photo-report?${search}`,
    headers: { authorization: `Bearer ${token}` },
  });
}

async function page(params: Record<string, string | number> = {}, token = tokens.admin) {
  const res = await feed(params, token);
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as Page;
}

const ids = (p: Page) => p.visits.flatMap((v) => v.photos.map((ph) => ph.id));

describe("the feed", () => {
  test("newest visits first, photos of a visit by time; the card; thumbnail or original", async () => {
    const p = await page();
    expect(p.visits.map((v) => v.visit_id)).toEqual([V2, V1, V3, V4]);
    expect(ids(p)).toEqual([F(3), F(2), F(1), F(4), F(5), F(6)]);
    expect(p.next_cursor).toBeNull();
    const [v2, v1, v3] = p.visits;
    expect(v2).toMatchObject({
      visit_date: "2026-10-14",
      started_at: "2026-10-14T09:00:00.000Z",
      status: "completed",
      user: { id: X, name: "Boris" },
      outlet: {
        id: O2,
        name: "Shop Two",
        address: null,
        chain: "Biedronka",
        timezone: "Europe/Warsaw",
      },
    });
    expect(v2?.photos[0]).toEqual({
      id: F(3),
      question_key: "pos_photo",
      question_label: "POS materials photo",
      task_id: null,
      product: { id: P1, name: "Cola" },
      taken_at: "2026-10-10T07:05:00.000Z",
      source: "gallery",
      old_photo: true,
      deleted_at: null,
      thumb_url: `https://files.test/${thumbKey(key(V2, F(3)))}`,
      url: `https://files.test/${key(V2, F(3))}`,
      url_expires_at: "2026-10-15T10:15:00.000Z",
    });
    // Without a thumbnail the feed shows the original.
    expect(v1?.photos.map((ph) => [ph.question_label, ph.thumb_url])).toEqual([
      ["Shelf photo before", `https://files.test/${thumbKey(key(V1, F(2)))}`],
      ["Shelf photo after", `https://files.test/${key(V1, F(1))}`],
    ]);
    expect(v3?.photos[0]).toMatchObject({
      question_key: null,
      question_label: null,
      task_id: TASK,
    });
    // Deleted by retention (ADR-0086): in the feed, without links.
    expect(v3?.photos[1]).toMatchObject({
      id: F(5),
      deleted_at: "2026-10-15T00:00:00.000Z",
      thumb_url: null,
      url: null,
      url_expires_at: null,
    });
  });

  test("pages by cursor: a visit cut by a page goes on with the same visit", async () => {
    const seen: string[] = [];
    const visits: string[] = [];
    let cursor: string | undefined;
    for (let n = 0; n < 10; n++) {
      const p = await page({ limit: 2, ...(cursor ? { cursor } : {}) });
      seen.push(...ids(p));
      visits.push(...p.visits.map((v) => v.visit_id));
      if (p.next_cursor === null) break;
      cursor = p.next_cursor;
    }
    expect(seen).toEqual([F(3), F(2), F(1), F(4), F(5), F(6)]);
    // Page 1: V2, V1 (F2); page 2: V1 (F1), V3 (F4); page 3: V3 (F5), V4.
    expect(visits).toEqual([V2, V1, V1, V3, V3, V4]);
    // The cursor keeps microseconds of the visit start (V1 starts at .123456).
    const first = await page({ limit: 2 });
    expect(decodePhotoCursor(first.next_cursor as string)?.[1]).toMatch(/\.123456\+00$/);
  });

  test("filters: period, chain, outlet, user, question, SKU", async () => {
    expect(ids(await page({ from: "2026-10-12", to: "2026-10-12" }))).toEqual([F(4), F(5)]);
    expect(ids(await page({ chain: "Biedronka" }))).toEqual([F(3)]);
    expect(ids(await page({ outlet_id: O1 }))).toEqual([F(2), F(1), F(4), F(5), F(6)]);
    expect(ids(await page({ user_id: X }))).toEqual([F(3)]);
    expect(ids(await page({ question_key: "shelf_photo_after" }))).toEqual([F(1)]);
    expect(ids(await page({ product_id: P1 }))).toEqual([F(3)]);
    expect(ids(await page({ chain: "Lidl" }))).toEqual([]);
  });

  test("a supervisor sees their subtree whatever the filters", async () => {
    expect(ids(await page({}, tokens.supervisor))).toEqual([F(2), F(1), F(4), F(5), F(6)]);
    expect(ids(await page({ user_id: X }, tokens.supervisor))).toEqual([]);
    expect(ids(await page({}, tokens.platform))).toHaveLength(6);
  });

  test("the client observer: no photos of tasks (ADR-0074 п. 1)", async () => {
    expect(ids(await page({}, tokens.observer))).toEqual([F(3), F(2), F(1), F(5), F(6)]);
  });

  test("refusals: another project, a bad cursor or period", async () => {
    expect((await feed({}, tokens.observer, IDS.otherProject)).statusCode).toBe(404);
    expect((await feed({}, tokens.admin, IDS.otherProject)).statusCode).toBe(404);
    const bad = await feed({ cursor: "not-a-cursor" });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().message).toBe("querystring/cursor: not a cursor of this list");
    const notOurs = encodePhotoCursor([
      "2026-10-14",
      "x",
      V1,
      "2026-10-14 07:30:00+00",
      F(1),
    ] as never);
    expect((await feed({ cursor: notOurs })).statusCode).toBe(400);
    const backwards = await feed({ from: "2026-10-20", to: "2026-10-01" });
    expect(backwards.statusCode).toBe(400);
    expect(backwards.json().message).toBe("querystring/to: before from");
    expect((await feed({ limit: 61 })).statusCode).toBe(400);
    expect((await feed({ from: "" })).statusCode).toBe(400);
  });
});

describe("the demo volume", () => {
  test("the first page of 60 within a second over 20 000 photos (RFC-5)", async () => {
    const other = IDS.otherProject;
    // 30 staff × 10 visits × 14 days ≈ 4 200 visits, 5 photos each.
    await query(
      h.db.ownerUrl,
      `INSERT INTO rpt.fact_visit (tenant_id, project_id, visit_id, visit_date, user_id, outlet_id,
         config_version, template_key, status, started_at, finished_at, revision, received_at)
       SELECT $1, $2, gen_random_uuid(), d, $3, gen_random_uuid(), 1, 'merch_visit', 'completed',
              d + make_interval(mins => n * 40), d + make_interval(mins => n * 40 + 20), 1, d
         FROM generate_series(date '2026-10-01', date '2026-10-14', interval '1 day') d,
              generate_series(1, 300) n`,
      [T, other, X],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO rpt.fact_photo (tenant_id, project_id, photo_id, visit_id, visit_date, user_id,
         outlet_id, question_key, source, taken_at, storage_key)
       SELECT v.tenant_id, v.project_id, gen_random_uuid(), v.visit_id, v.visit_date, v.user_id,
              v.outlet_id, 'shelf_photo_before', 'camera', v.started_at + make_interval(mins => k),
              v.visit_id || '/' || k || '.jpg'
         FROM rpt.fact_visit v, generate_series(1, 5) k
        WHERE v.project_id = $1`,
      [other],
    );
    await query(h.db.ownerUrl, "ANALYZE rpt.fact_photo");
    await query(h.db.ownerUrl, "ANALYZE rpt.fact_visit");
    // Warm-up: connections and the catalog cache, as on a screen opened before.
    await feed({ limit: 60 }, tokens.platform, other);
    const started = performance.now();
    const res = await feed({ limit: 60 }, tokens.platform, other);
    const ms = performance.now() - started;
    expect(res.statusCode).toBe(200);
    expect(ids(res.json())).toHaveLength(60);
    expect(res.json().visits[0].visit_date).toBe("2026-10-14");
    expect(ms).toBeLessThan(1000);
  });
});
