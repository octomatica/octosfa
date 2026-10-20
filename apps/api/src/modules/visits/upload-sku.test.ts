// S2-U1, S2-10, S2-9: visit acceptance with the SKU snapshot and the condition context
// (ADR-0027) against Postgres in a container. Slice 1 acceptance is in upload.test.ts.
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, mobileToken, OUTLET, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.mobile.prefix;
const CONFIG = 2;
const DEVICE_TIME = "2026-10-17T10:31:00+02:00";

/** SKU of project A: two active and a deactivated one; of the other project of A; of tenant B. */
const SKU = {
  x: "0e000000-0000-4000-8000-0000000000a1",
  y: "0e000000-0000-4000-8000-0000000000a2",
  off: "0e000000-0000-4000-8000-0000000000a3",
  otherProject: "0e000000-0000-4000-8000-0000000000a4",
  b: "0e000000-0000-4000-8000-0000000000b1",
};

/**
 * `sku_check`: availability by SKU (shelf photo only for brand X, from the gallery allowed),
 * facings by SKU (optional) and a promo block only in Lidl.
 */
const SKU_TEMPLATE = {
  key: "sku_check",
  title: "SKU check",
  blocks: [
    {
      key: "avail",
      title: "Availability",
      required: true,
      repeat: { mode: "per_product", product_list: "core" },
      questions: [
        { key: "on_shelf", type: "boolean", label: "On shelf?", required: true },
        {
          key: "shelf_photo",
          type: "photo",
          label: "Shelf",
          allow_gallery: true,
          max_count: 2,
          visible_if: { product_attr: "brand", op: "eq", value: "X" },
        },
      ],
    },
    {
      key: "facings",
      title: "Facings",
      repeat: { mode: "per_product", product_list: "core" },
      questions: [
        { key: "facings_count", type: "number", label: "Facings", integer: true },
        { key: "shelf_price", type: "money", label: "Price" },
      ],
    },
    {
      key: "promo",
      title: "Promo",
      required: true,
      repeat: { mode: "single" },
      visible_if: { attr: "chain", op: "eq", value: "Lidl" },
      questions: [{ key: "promo_ok", type: "boolean", label: "Promo OK?", required: true }],
    },
  ],
};

function configDocument(version: number, extraRequired = false) {
  const doc = JSON.parse(
    readFileSync(
      new URL("../../../../../contracts/fixtures/configs/slice1_visit.json", import.meta.url),
      "utf8",
    ),
  );
  doc.config_version = version;
  const template = structuredClone(SKU_TEMPLATE);
  if (extraRequired) {
    (template.blocks[0] as { questions: unknown[] }).questions.push({
      key: "price_ok",
      type: "boolean",
      label: "Price OK?",
      required: true,
    });
  }
  doc.templates.push(template);
  return doc;
}

async function seed(db: TestDatabase) {
  await seedVisits(db);
  const products: [string, string, string, string, string | null, boolean][] = [
    [SKU.x, IDS.tenant, IDS.project, "SKU-X", "X", true],
    [SKU.y, IDS.tenant, IDS.project, "SKU-Y", "Y", true],
    [SKU.off, IDS.tenant, IDS.project, "SKU-OFF", "X", false],
    [SKU.otherProject, IDS.tenant, IDS.otherProject, "SKU-X", "X", true],
    [SKU.b, B.tenant, B.project, "SKU-X", "X", true],
  ];
  for (const [id, tenant, project, code, brand, active] of products) {
    await query(
      db.ownerUrl,
      `INSERT INTO product (id, tenant_id, project_id, external_code, name, brand, active)
       VALUES ($1, $2, $3, $4, 'SKU', $5, $6)`,
      [id, tenant, project, code, brand, active],
    );
  }
  for (const [tenant, project] of [
    [IDS.tenant, IDS.project],
    [B.tenant, B.project],
  ]) {
    await query(
      db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [tenant, project, CONFIG, JSON.stringify(configDocument(CONFIG)), USERS.projectAdmin.id],
    );
  }
  await query(
    db.ownerUrl,
    `INSERT INTO assignment (tenant_id, project_id, user_id, outlet_id, active)
     VALUES ($1, $2, $3, $4, true), ($5, $6, $7, $8, true)`,
    [
      IDS.tenant,
      IDS.project,
      USERS.fieldWorker.id,
      OUTLET.a,
      B.tenant,
      B.project,
      B.worker.id,
      OUTLET.b,
    ],
  );
}

let h: Harness;
let worker: string;
let workerB: string;

beforeAll(async () => {
  h = await harness(undefined, { seed });
  worker = await mobileToken(h, USERS.fieldWorker.email);
  workerB = await mobileToken(h, B.worker.email);
});

afterAll(async () => {
  await h?.close();
});

type Snapshot = { block: string; products: { id: string; attrs?: Record<string, string> }[] };

/**
 * A visit of `sku_check` in Lidl: X on the shelf with a gallery photo without location, Y not on
 * the shelf, nothing on facings, promo OK.
 */
function skuBody(o: { photo?: string; outlet?: string; skuX?: string; skuY?: string } = {}) {
  const photo = o.photo ?? randomUUID();
  const x = o.skuX ?? SKU.x;
  const y = o.skuY ?? SKU.y;
  return {
    outlet_id: o.outlet ?? OUTLET.a,
    config_version: CONFIG,
    template_key: "sku_check",
    revision: 1,
    started_at: "2026-10-17T08:00:00Z",
    finished_at: "2026-10-17T08:25:00Z",
    answers: [
      { key: "on_shelf", product: x, value: true },
      { key: "shelf_photo", product: x, value: [photo] },
      { key: "on_shelf", product: y, value: false },
      { key: "promo_ok", value: true },
    ] as { key: string; product?: string; value: unknown }[],
    photos: [
      {
        id: photo,
        question_key: "shelf_photo",
        taken_at: "2026-10-16T18:00:00Z",
        source: "gallery",
      },
    ],
    context: {
      outlet: { chain: "Lidl" },
      snapshots: [
        {
          block: "avail",
          products: [
            { id: x, attrs: { brand: "X" } },
            { id: y, attrs: { brand: "Y" } },
          ],
        },
        { block: "facings", products: [] },
      ] as Snapshot[],
    },
  };
}

function putVisit(id: string, body: unknown, o: { token?: string; project?: string } = {}) {
  return h.app.inject({
    method: "PUT",
    url: `${API}/projects/${o.project ?? IDS.project}/visits/${id}`,
    headers: { authorization: `Bearer ${o.token ?? worker}`, "x-device-time": DEVICE_TIME },
    payload: body as Record<string, unknown>,
  });
}

const answersOf = (id: string) =>
  query(
    h.db.ownerUrl,
    `SELECT question_key, product_id, value FROM answer WHERE visit_id = $1
     ORDER BY question_key, product_id`,
    [id],
  );

async function expectInvalidAnswers(res: Awaited<ReturnType<typeof putVisit>>, errors: unknown[]) {
  expect(res.statusCode, res.body).toBe(422);
  expect(res.json()).toMatchObject({ code: "invalid_answers", errors });
}

describe("S2-U1: a visit with a per_product block", () => {
  test("201: answers and photos by SKU, the context stored; the repeat 200 without changes", async () => {
    const id = randomUUID();
    const body = skuBody();
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    const photo = body.photos[0]?.id;
    expect(res.json()).toEqual({ missing_photo_ids: [photo] });

    expect(await answersOf(id)).toEqual([
      { question_key: "on_shelf", product_id: SKU.x, value: true },
      { question_key: "on_shelf", product_id: SKU.y, value: false },
      { question_key: "promo_ok", product_id: null, value: true },
      { question_key: "shelf_photo", product_id: SKU.x, value: [photo] },
    ]);
    // S2-9: a gallery photo comes without location (ADR-0027 п. 6).
    expect(
      await query(
        h.db.ownerUrl,
        "SELECT product_id, source, latitude, taken_at FROM photo WHERE visit_id = $1",
        [id],
      ),
    ).toEqual([
      {
        product_id: SKU.x,
        source: "gallery",
        latitude: null,
        taken_at: new Date("2026-10-16T18:00:00Z"),
      },
    ]);
    const [visit] = await query(
      h.db.ownerUrl,
      "SELECT context, content_hash FROM visit WHERE id = $1",
      [id],
    );
    expect(visit?.context).toEqual(body.context);

    const again = await putVisit(id, body);
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json()).toEqual({ missing_photo_ids: [photo] });
    expect(await answersOf(id)).toHaveLength(4);
    const [after] = await query(h.db.ownerUrl, "SELECT content_hash FROM visit WHERE id = $1", [
      id,
    ]);
    expect(after?.content_hash).toBe(visit?.content_hash);
  });

  test("SKU in upper case are stored in lower case; the repeat in lower case is the same visit", async () => {
    const id = randomUUID();
    const upper = skuBody({ skuX: SKU.x.toUpperCase(), skuY: SKU.y.toUpperCase() });
    expect((await putVisit(id, upper)).statusCode).toBe(201);
    expect((await answersOf(id)).map((a) => a.product_id)).toEqual([SKU.x, SKU.y, null, SKU.x]);
    const [visit] = await query(h.db.ownerUrl, "SELECT context FROM visit WHERE id = $1", [id]);
    expect(visit?.context.snapshots[0].products.map((p: { id: string }) => p.id)).toEqual([
      SKU.x,
      SKU.y,
    ]);
    const lower = { ...upper, answers: skuBody({ photo: String(upper.photos[0]?.id) }).answers };
    lower.context = skuBody().context;
    expect((await putVisit(id, lower)).statusCode).toBe(200);
  });

  test("a deactivated SKU of the project is accepted: the snapshot was made before", async () => {
    const res = await putVisit(randomUUID(), skuBody({ skuY: SKU.off }));
    expect(res.statusCode, res.body).toBe(201);
  });

  test("the context decides, not the current catalog: the outlet has no chain, the visit says Lidl", async () => {
    const body = skuBody();
    body.answers = body.answers.filter((a) => a.key !== "promo_ok");
    await expectInvalidAnswers(await putVisit(randomUUID(), body), [
      { key: "promo", code: "required" },
    ]);
  });

  test("answers to hidden questions are not stored (ADR-0025 п. 4)", async () => {
    const id = randomUUID();
    const body = skuBody();
    // Hidden by the context: Biedronka has no promo, its answer is dropped.
    body.context.outlet = { chain: "Biedronka" };
    body.context.snapshots[1] = { block: "facings", products: [{ id: SKU.y }] };
    body.answers.push({ key: "facings_count", product: SKU.y, value: 4 });
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    expect((await answersOf(id)).map((a) => [a.question_key, a.product_id])).toEqual([
      ["facings_count", SKU.y],
      ["on_shelf", SKU.x],
      ["on_shelf", SKU.y],
      ["shelf_photo", SKU.x],
    ]);
  });

  test("an answer on a SKU outside the snapshot: 422 unknown_product", async () => {
    const body = skuBody();
    body.answers.push({ key: "facings_count", product: SKU.y, value: 2 });
    // SKU.y is in the snapshot of avail, not of facings.
    await expectInvalidAnswers(await putVisit(randomUUID(), body), [
      { key: "facings_count", product: SKU.y, code: "unknown_product" },
    ]);
    const outside = skuBody();
    outside.answers.push({ key: "on_shelf", product: SKU.off, value: true });
    await expectInvalidAnswers(await putVisit(randomUUID(), outside), [
      { key: "on_shelf", product: SKU.off, code: "unknown_product" },
    ]);
  });

  test("a SKU of the snapshot not of the project: 422, nothing stored (S2-11)", async () => {
    for (const sku of [randomUUID(), SKU.otherProject, SKU.b]) {
      const id = randomUUID();
      const res = await putVisit(id, skuBody({ skuY: sku }));
      await expectInvalidAnswers(res, [{ key: "avail", product: sku, code: "unknown_product" }]);
      expect(await query(h.db.ownerUrl, "SELECT 1 FROM visit WHERE id = $1", [id])).toEqual([]);
    }
  });

  test("tenant B cannot name a SKU of A; its own SKU is accepted", async () => {
    const opts = { token: workerB, project: B.project };
    const ofA = skuBody({ outlet: OUTLET.b, skuX: SKU.b, skuY: SKU.x });
    await expectInvalidAnswers(await putVisit(randomUUID(), ofA, opts), [
      { key: "avail", product: SKU.x, code: "unknown_product" },
    ]);
    const own = skuBody({ outlet: OUTLET.b, skuX: SKU.b });
    own.answers = own.answers.filter((a) => a.product !== SKU.y);
    own.context.snapshots[0] = { block: "avail", products: [{ id: SKU.b, attrs: { brand: "X" } }] };
    const res = await putVisit(randomUUID(), own, opts);
    expect(res.statusCode, res.body).toBe(201);
  });

  test("snapshot errors: no snapshot, an unknown block, a SKU twice", async () => {
    const none = { ...skuBody(), context: { outlet: { chain: "Lidl" } } };
    await expectInvalidAnswers(await putVisit(randomUUID(), none), [
      { key: "avail", code: "unknown_product" },
      { key: "facings", code: "unknown_product" },
    ]);
    const { context: _, ...withoutContext } = skuBody();
    await expectInvalidAnswers(await putVisit(randomUUID(), withoutContext), [
      { key: "avail", code: "unknown_product" },
      { key: "facings", code: "unknown_product" },
    ]);
    const bad = skuBody();
    bad.context.snapshots.push({ block: "promo", products: [] });
    bad.context.snapshots[1] = { block: "facings", products: [{ id: SKU.x }, { id: SKU.x }] };
    await expectInvalidAnswers(await putVisit(randomUUID(), bad), [
      { key: "facings", product: SKU.x, code: "duplicate" },
      { key: "promo", code: "unknown_key" },
    ]);
  });

  test("one photo in the answers of two SKU: 422 invalid_photos (ADR-0027 п. 5)", async () => {
    const body = skuBody();
    body.context.snapshots[0] = {
      block: "avail",
      products: [
        { id: SKU.x, attrs: { brand: "X" } },
        { id: SKU.y, attrs: { brand: "X" } },
      ],
    };
    body.answers.push({ key: "shelf_photo", product: SKU.y, value: [body.photos[0]?.id] });
    const res = await putVisit(randomUUID(), body);
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("invalid_photos");
  });

  test("a photo in the answer to a hidden question: 422 invalid_photos (the answer is dropped)", async () => {
    const body = skuBody();
    // The shelf photo is only for brand X: for Y the question is hidden and its answer dropped,
    // so the photo metadata names no stored answer.
    const hidden = randomUUID();
    body.answers.push({ key: "shelf_photo", product: SKU.y, value: [hidden] });
    body.photos.push({
      id: hidden,
      question_key: "shelf_photo",
      taken_at: "2026-10-17T08:10:00Z",
      source: "camera",
    });
    const res = await putVisit(randomUUID(), body);
    expect(res.statusCode, res.body).toBe(422);
    expect(res.json().code).toBe("invalid_photos");
  });
});

describe("S2-10: a started visit stays on its version", () => {
  test("version 3 adds a required question; a visit of version 2 is accepted without it", async () => {
    const [newer] = await query(
      h.db.ownerUrl,
      `INSERT INTO config_version (tenant_id, project_id, version, document, published_by)
       VALUES ($1, $2, 3, $3::jsonb, $4) RETURNING id`,
      [IDS.tenant, IDS.project, JSON.stringify(configDocument(3, true)), USERS.projectAdmin.id],
    );
    await query(h.db.ownerUrl, "UPDATE project SET current_config_version_id = $1 WHERE id = $2", [
      newer?.id,
      IDS.project,
    ]);
    const id = randomUUID();
    const res = await putVisit(id, skuBody());
    expect(res.statusCode, res.body).toBe(201);
    const [visit] = await query(h.db.ownerUrl, "SELECT config_version FROM visit WHERE id = $1", [
      id,
    ]);
    expect(visit?.config_version).toBe(CONFIG);
    // The next visit by version 3 needs the new question.
    await expectInvalidAnswers(await putVisit(randomUUID(), { ...skuBody(), config_version: 3 }), [
      { key: "price_ok", product: SKU.x, code: "required" },
      { key: "price_ok", product: SKU.y, code: "required" },
    ]);
  });
});

describe("a visit of slice 1 without context (ADR-0027 п. 1, 3)", () => {
  /** A slice 1 visit with fixed ids, in mixed case: its hash before ADR-0027 is known. */
  const body = {
    outlet_id: OUTLET.a.toUpperCase(),
    config_version: CONFIG,
    template_key: "slice1_visit",
    revision: 1,
    started_at: "2026-10-17T08:00:00Z",
    finished_at: "2026-10-17T08:25:00Z",
    start: { latitude: 52.23, longitude: 21.01, accuracy_m: 9 },
    answers: [
      { key: "shelf_photo_before", value: ["0F000000-0000-4000-8000-0000000001A1"] },
      { key: "display_ok", value: true },
      { key: "price_tags_ok", value: false },
      { key: "shelf_photo_after", value: ["0f000000-0000-4000-8000-0000000001a2"] },
    ],
    photos: [
      {
        id: "0F000000-0000-4000-8000-0000000001A1",
        question_key: "shelf_photo_before",
        taken_at: "2026-10-17T08:02:00Z",
        source: "camera",
      },
      {
        id: "0f000000-0000-4000-8000-0000000001a2",
        question_key: "shelf_photo_after",
        taken_at: "2026-10-17T08:24:00Z",
        location: { latitude: 52.23, longitude: 21.01 },
        source: "camera",
      },
    ],
  };
  /** contentHash(lowerIds(body)) of `main` before ADR-0027 (accept.ts of commit 26e6c34). */
  const HASH_BEFORE = "ec7618d2a4e034bfc10a88592b4d9f30feb5006dcbaa3746e2601a9e358333bc";

  test("accepted with the same hash as before; context: null is the same visit", async () => {
    const id = randomUUID();
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    const [visit] = await query(
      h.db.ownerUrl,
      "SELECT context, content_hash FROM visit WHERE id = $1",
      [id],
    );
    expect(visit).toEqual({ context: null, content_hash: HASH_BEFORE });
    expect((await answersOf(id)).every((a) => a.product_id === null)).toBe(true);
    expect((await putVisit(id, { ...body, context: null })).statusCode).toBe(200);
  });
});

describe("money answers keep their decimal string (RFC-2: no float)", () => {
  test('12.50 is stored and read back as "12.50", not 12.5', async () => {
    const id = randomUUID();
    const body = skuBody();
    body.answers.push({ key: "shelf_price", product: SKU.x, value: "12.50" });
    body.context.snapshots[1] = { block: "facings", products: [{ id: SKU.x }] };
    const res = await putVisit(id, body);
    expect(res.statusCode, res.body).toBe(201);
    const [stored] = await query(
      h.db.ownerUrl,
      `SELECT value, jsonb_typeof(value) AS type FROM answer
       WHERE visit_id = $1 AND question_key = 'shelf_price'`,
      [id],
    );
    expect(stored).toEqual({ value: "12.50", type: "string" });
    // The read side returns it as stored: a JSON string that looks like a number stays a string.
    const read = await h.visits.reader.get({ tenantId: IDS.tenant, projectId: IDS.project }, id);
    expect(read?.answers.find((a) => a.questionKey === "shelf_price")?.value).toBe("12.50");
  });
});

describe("2.14: the card of the admin app reads answers and photos by SKU", () => {
  const ADMIN = SURFACES.admin.prefix;
  let admin: string;

  beforeAll(async () => {
    const res = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/auth/login`,
      payload: { email: USERS.projectAdmin.email, password: PASSWORD },
    });
    admin = res.json().access_token;
  });

  const card = (id: string) =>
    h.app.inject({
      method: "GET",
      url: `${ADMIN}/projects/${IDS.project}/visits/${id}`,
      headers: { authorization: `Bearer ${admin}` },
    });

  test("rows of a per_product block are its snapshot; answers and photos carry their SKU", async () => {
    const id = randomUUID();
    const body = skuBody();
    expect((await putVisit(id, body)).statusCode).toBe(201);
    // The read side of `visits`: answers and photos with their SKU, the context as sent.
    const read = await h.visits.reader.get({ tenantId: IDS.tenant, projectId: IDS.project }, id);
    expect(read?.context).toEqual(body.context);
    expect(read?.answers.map((a) => [a.questionKey, a.productId])).toEqual(
      expect.arrayContaining([
        ["on_shelf", SKU.x],
        ["on_shelf", SKU.y],
        ["promo_ok", null],
      ]),
    );
    expect(read?.photos.map((p) => p.productId)).toEqual([SKU.x]);
    const res = await card(id);
    expect(res.statusCode, res.body).toBe(200);
    const visit = res.json();
    expect(visit.currency).toBe("EUR");
    const blocks = new Map(
      visit.template.blocks.map((b: { key: string }) => [b.key, b] as [string, unknown]),
    );
    expect(blocks.get("avail")).toMatchObject({
      repeat: "per_product",
      products: [
        { id: SKU.x, external_code: "SKU-X", name: "SKU", attrs: { brand: "X" } },
        { id: SKU.y, external_code: "SKU-Y", name: "SKU", attrs: { brand: "Y" } },
      ],
    });
    // ADR-0027: what the device evaluated conditions by is visible in the card.
    expect(visit.context).toEqual({ outlet: { chain: "Lidl" } });
    expect(blocks.get("facings")).toMatchObject({ repeat: "per_product", products: [] });
    expect(blocks.get("promo")).toMatchObject({ repeat: "single", products: [] });
    const photo = body.photos[0]?.id;
    expect(visit.answers).toEqual(
      expect.arrayContaining([
        { question_key: "on_shelf", product_id: SKU.x, value: true },
        { question_key: "on_shelf", product_id: SKU.y, value: false },
        { question_key: "shelf_photo", product_id: SKU.x, value: [photo] },
        { question_key: "promo_ok", product_id: null, value: true },
      ]),
    );
    expect(visit.photos).toEqual([
      expect.objectContaining({
        id: photo,
        product_id: SKU.x,
        source: "gallery",
        taken_at: "2026-10-16T18:00:00.000Z",
        location: null,
      }),
    ]);
  });

  test("a deactivated SKU of the snapshot is still a row with its code", async () => {
    const id = randomUUID();
    expect((await putVisit(id, skuBody({ skuY: SKU.off }))).statusCode).toBe(201);
    const blocks = (await card(id)).json().template.blocks;
    expect(blocks[0].products.map((p: { external_code: string }) => p.external_code)).toEqual([
      "SKU-X",
      "SKU-OFF",
    ]);
  });

  test("a per_product visit stored without context: rows from its answers, no attributes", async () => {
    const id = randomUUID();
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version,
                          template_key, status, started_at, finished_at, local_date,
                          device_time, received_at, content_hash)
       VALUES ($1, $2, $3, $4, $5, $6, 'sku_check', 'completed', '2026-10-17T08:00:00Z',
               '2026-10-17T08:25:00Z', '2026-10-17', '2026-10-17T08:26:00Z',
               '2026-10-17T08:27:00Z', 'h-2.14-sku')`,
      [id, IDS.tenant, IDS.project, USERS.fieldWorker.id, OUTLET.a, CONFIG],
    );
    // One by one: the rows follow the order the answers were stored in.
    for (const [sku, value] of [
      [SKU.y, "true"],
      [SKU.x, "false"],
    ]) {
      await query(
        h.db.ownerUrl,
        `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key,
                             product_id, value)
         VALUES ($1, $2, $3, '2026-10-17', 'on_shelf', $4, $5::jsonb)`,
        [IDS.tenant, IDS.project, id, sku, value],
      );
    }
    const visit = (await card(id)).json();
    expect(visit.context).toBeNull();
    expect(visit.template.blocks[0].products).toEqual([
      { id: SKU.y, external_code: "SKU-Y", name: "SKU", attrs: null },
      { id: SKU.x, external_code: "SKU-X", name: "SKU", attrs: null },
    ]);
  });

  test("a visit without context: single blocks have no rows, answers no SKU", async () => {
    const id = randomUUID();
    await query(
      h.db.ownerUrl,
      `INSERT INTO visit (id, tenant_id, project_id, user_id, outlet_id, config_version,
                          template_key, status, started_at, finished_at, local_date,
                          device_time, received_at, content_hash)
       VALUES ($1, $2, $3, $4, $5, $6, 'slice1_visit', 'completed', '2026-10-17T08:00:00Z',
               '2026-10-17T08:25:00Z', '2026-10-17', '2026-10-17T08:26:00Z',
               '2026-10-17T08:27:00Z', 'h-2.14')`,
      [id, IDS.tenant, IDS.project, USERS.fieldWorker.id, OUTLET.a, CONFIG],
    );
    await query(
      h.db.ownerUrl,
      `INSERT INTO answer (tenant_id, project_id, visit_id, local_date, question_key, value)
       VALUES ($1, $2, $3, '2026-10-17', 'display_ok', 'true')`,
      [IDS.tenant, IDS.project, id],
    );
    const visit = (await card(id)).json();
    expect(
      visit.template.blocks.every(
        (b: { repeat: string; products: unknown[] }) =>
          b.repeat === "single" && b.products.length === 0,
      ),
    ).toBe(true);
    expect(visit.answers).toEqual([{ question_key: "display_ok", product_id: null, value: true }]);
  });
});
