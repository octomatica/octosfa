// Pure parts of visit acceptance (ADR-0017, ADR-0027, ADR-0040): normalisation, hash, local date,
// photo key, the visit context, the photo ↔ answer check, geofence, duration, clock skew and the
// shape of a cancellation, the task results (ADR-0055).
import { parseVisitConfig, type Template } from "@sfa/config";
import { describe, expect, test } from "vitest";
import {
  CLOCK_SKEW_LIMIT_SECONDS,
  canonicalJson,
  checkContext,
  checkTaskResults,
  clockSkewFlagged,
  contentHash,
  correctionTime,
  DEFAULT_GEOFENCE_RADIUS_M,
  distanceMeters,
  durationFlag,
  geofence,
  isHeaderOnly,
  localDate,
  lowerIds,
  photoKey,
  photoProducts,
  serverStart,
  snapshotProductIds,
  storedAnswers,
} from "./accept.ts";

const U1 = "0F000000-0000-4000-8000-0000000000AA";
const U2 = "0f000000-0000-4000-8000-0000000000bb";

describe("lowerIds", () => {
  test("lower-cases the outlet, the photo ids and their mentions in answers, the SKU of answers, nothing else", () => {
    const text = "AB000000-0000-4000-8000-0000000000CD";
    const body = {
      outlet_id: U1,
      template_key: "T",
      answers: [
        { key: "photo", value: [U1, U2.toUpperCase()] },
        { key: "choice", value: ["A", text] },
        { key: "comment", value: text },
        { key: "SKU", product: text, value: 1 },
      ],
      photos: [
        { id: U1, question_key: "photo" },
        { id: U2, question_key: "photo" },
      ],
    };
    expect(lowerIds(body)).toEqual({
      outlet_id: U1.toLowerCase(),
      template_key: "T",
      answers: [
        { key: "photo", value: [U1.toLowerCase(), U2] },
        { key: "choice", value: ["A", text] },
        { key: "comment", value: text },
        { key: "SKU", product: text.toLowerCase(), value: 1 },
      ],
      photos: [
        { id: U1.toLowerCase(), question_key: "photo" },
        { id: U2, question_key: "photo" },
      ],
    });
  });

  test("lower-cases the SKU of the snapshots; a SKU of an answer that is no UUID stays as sent", () => {
    const body = {
      outlet_id: U2,
      answers: [{ key: "q", product: "Sku-1", value: true }],
      photos: [],
      context: {
        outlet: { chain: "Lidl" },
        snapshots: [{ block: "B", products: [{ id: U1, attrs: { brand: "X" } }, { id: U2 }] }],
      },
    };
    expect(lowerIds(body)).toEqual({
      ...body,
      context: {
        outlet: { chain: "Lidl" },
        snapshots: [
          { block: "B", products: [{ id: U1.toLowerCase(), attrs: { brand: "X" } }, { id: U2 }] },
        ],
      },
    });
    const outletOnly = { ...body, context: { outlet: { chain: "Lidl" } } };
    expect(lowerIds(outletOnly)).toEqual(outletOnly);
  });

  test("ADR-0027 п. 3: a visit without context hashes as before, a null context as none", () => {
    const before = { outlet_id: U2, answers: [{ key: "q", value: true }], photos: [] };
    const hash = contentHash(lowerIds(before));
    expect(contentHash(lowerIds({ ...before, context: null }))).toBe(hash);
    expect(contentHash(lowerIds({ ...before, context: undefined }))).toBe(hash);
    expect(contentHash(lowerIds({ ...before, context: {} }))).not.toBe(hash);
    expect(lowerIds({ ...before, context: null })).toEqual(before);
  });
});

describe("canonicalJson and contentHash", () => {
  test("keys are sorted at every level, arrays keep their order, undefined is dropped", () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: "x" }, u: undefined })).toBe(
      '{"a":{"c":"x","d":[2,1]},"b":1}',
    );
    expect(canonicalJson([null, true, "s"])).toBe('[null,true,"s"]');
  });

  test("same content, same hash; another order of an array, another hash", () => {
    const a = contentHash({ x: 1, y: [1, 2] });
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash({ y: [1, 2], x: 1 })).toBe(a);
    expect(contentHash({ x: 1, y: [2, 1] })).not.toBe(a);
  });
});

describe("localDate", () => {
  test("the date in the zone of the outlet", () => {
    const instant = new Date("2026-09-30T22:10:00Z");
    expect(localDate(instant, "Europe/Warsaw")).toBe("2026-10-01");
    expect(localDate(instant, "UTC")).toBe("2026-09-30");
    expect(localDate(instant, "America/New_York")).toBe("2026-09-30");
  });
});

test("photoKey: project/yyyy/mm/visit/photo.jpg by the local date", () => {
  expect(photoKey("p", "2026-10-01", "v", "f")).toBe("p/2026/10/v/f.jpg");
});

const SKU1 = "0e000000-0000-4000-8000-000000000001";
const SKU2 = "0e000000-0000-4000-8000-000000000002";

/** A template with a single block and a per_product block, both with photo questions. */
function templateOf(): Template {
  const parsed = parseVisitConfig({
    schema_version: 1,
    config_version: 1,
    published_at: "2026-10-18T09:00:00Z",
    currency: "EUR",
    templates: [
      {
        key: "t",
        title: "T",
        blocks: [
          {
            key: "b",
            title: "B",
            repeat: { mode: "single" },
            questions: [
              { key: "cam", type: "photo", label: "Camera", max_count: 3 },
              { key: "gal", type: "photo", label: "Gallery", allow_gallery: true, max_count: 3 },
              { key: "ok", type: "boolean", label: "OK" },
            ],
          },
          {
            key: "avail",
            title: "Availability",
            repeat: { mode: "per_product", product_list: "core" },
            questions: [{ key: "shelf", type: "photo", label: "Shelf", max_count: 3 }],
          },
          {
            key: "price",
            title: "Price",
            repeat: { mode: "per_product", product_list: "core" },
            questions: [{ key: "price_ok", type: "boolean", label: "Price OK" }],
          },
        ],
      },
    ],
  });
  if (!parsed.ok) throw new Error("fixture config does not parse");
  return parsed.config.templates[0] as Template;
}

describe("checkContext (ADR-0027 п. 2)", () => {
  const template = templateOf();
  const both = new Set([SKU1, SKU2]);

  test("snapshots of every per_product block give the context of the validator", () => {
    const context = {
      outlet: { chain: "Lidl" },
      snapshots: [
        { block: "avail", products: [{ id: SKU1, attrs: { brand: "X" } }, { id: SKU2 }] },
        { block: "price", products: [] },
      ],
    };
    expect(snapshotProductIds(context)).toEqual([SKU1, SKU2]);
    expect(checkContext(template, context, both)).toEqual({
      ok: true,
      context: {
        outlet: { chain: "Lidl" },
        snapshots: {
          avail: [
            { id: SKU1, attrs: { brand: "X" } },
            { id: SKU2, attrs: {} },
          ],
          price: [],
        },
      },
    });
  });

  test("a template without per_product blocks needs no context", () => {
    const single: Template = { ...template, blocks: [template.blocks[0] as Template["blocks"][0]] };
    expect(snapshotProductIds(undefined)).toEqual([]);
    expect(checkContext(single, undefined, new Set())).toEqual({
      ok: true,
      context: { outlet: {}, snapshots: {} },
    });
    expect(checkContext(single, null, new Set())).toMatchObject({ ok: true });
  });

  test("errors in the codes of the validator, snapshots first, then blocks without one", () => {
    const context = {
      snapshots: [
        { block: "b", products: [] },
        { block: "nope", products: [{ id: SKU1 }] },
        { block: "avail", products: [{ id: SKU1 }, { id: SKU2 }, { id: SKU1 }] },
        { block: "avail", products: [] },
      ],
    };
    expect(checkContext(template, context, new Set([SKU1]))).toEqual({
      ok: false,
      errors: [
        { key: "b", code: "unknown_key" },
        { key: "nope", code: "unknown_key" },
        { key: "avail", product: SKU2, code: "unknown_product" },
        { key: "avail", product: SKU1, code: "duplicate" },
        { key: "avail", code: "duplicate" },
        { key: "price", code: "unknown_product" },
      ],
    });
    expect(checkContext(template, undefined, both)).toEqual({
      ok: false,
      errors: [
        { key: "avail", code: "unknown_product" },
        { key: "price", code: "unknown_product" },
      ],
    });
  });
});

test("storedAnswers: without «no answer» by the question type, the rest in order", () => {
  expect(
    storedAnswers(templateOf(), [
      { key: "cam", value: [] },
      { key: "gal", value: [U2] },
      { key: "ok", value: false },
      { key: "shelf", product: SKU1, value: [] },
      { key: "shelf", product: SKU2, value: [U1] },
      { key: "price_ok", product: SKU1, value: true },
    ]),
  ).toEqual([
    { key: "gal", value: [U2] },
    { key: "ok", value: false },
    { key: "shelf", product: SKU2, value: [U1] },
    { key: "price_ok", product: SKU1, value: true },
  ]);
});

describe("photoProducts", () => {
  const template = templateOf();
  const answers = [
    { key: "cam", value: [U2] },
    { key: "gal", value: [U1] },
    { key: "ok", value: true },
  ];
  const cam = { id: U2, question_key: "cam", source: "camera" as const };
  const gal = { id: U1, question_key: "gal", source: "gallery" as const };

  test("metadata and answers name the same photos; the SKU of each photo", () => {
    expect(photoProducts(template, answers, [gal, cam])).toEqual(
      new Map([
        [U1, null],
        [U2, null],
      ]),
    );
    expect(photoProducts(template, [{ key: "ok", value: true }], [])).toEqual(new Map());
  });

  test("ADR-0027 п. 5: a photo of a per_product answer gets its SKU", () => {
    const shelf1 = { id: U1, question_key: "shelf", source: "camera" as const };
    const shelf2 = { id: U2, question_key: "shelf", source: "camera" as const };
    const perSku = [
      { key: "shelf", product: SKU1, value: [U1] },
      { key: "shelf", product: SKU2, value: [U2] },
    ];
    expect(photoProducts(template, perSku, [shelf1, shelf2])).toEqual(
      new Map([
        [U1, SKU1],
        [U2, SKU2],
      ]),
    );
    // One photo in the answers of two SKU.
    const twice = [
      { key: "shelf", product: SKU1, value: [U1] },
      { key: "shelf", product: SKU2, value: [U1] },
    ];
    expect(photoProducts(template, twice, [shelf1])).toBeUndefined();
  });

  test.each([
    ["an answer without metadata", answers, [cam]],
    ["metadata without an answer", [{ key: "cam", value: [U2] }], [cam, gal]],
    ["metadata under another question", answers, [cam, { ...gal, question_key: "cam" }]],
    ["duplicate metadata", answers, [cam, cam, gal]],
    ["gallery without allow_gallery", answers, [{ ...cam, source: "gallery" as const }, gal]],
    [
      "metadata of a non-photo question",
      answers,
      [cam, gal, { ...cam, id: "x", question_key: "ok" }],
    ],
    [
      "metadata of an unknown question",
      answers,
      [cam, gal, { ...cam, id: "x", question_key: "nope" }],
    ],
    [
      "one photo in two answers",
      [
        { key: "cam", value: [U2] },
        { key: "gal", value: [U2] },
      ],
      [cam],
    ],
  ])("%s: undefined", (_name, a, p) => {
    expect(photoProducts(template, a, p)).toBeUndefined();
  });
});

describe("ADR-0040 п. 1: null of a field added in slice 3 is its absence", () => {
  const body = { outlet_id: U1, answers: [], photos: [] };
  test("the hash does not change", () => {
    const withNulls = {
      ...body,
      status: null,
      finished_at: null,
      cancel_reason: null,
      cancel_comment: null,
      cancelled_at: null,
      corrected_at: null,
      duration_seconds: null,
    };
    expect(contentHash(lowerIds(withNulls))).toBe(contentHash(lowerIds(body)));
    expect(contentHash(lowerIds({ ...body, duration_seconds: 0 }))).not.toBe(
      contentHash(lowerIds(body)),
    );
  });
  test("a body of slice 2 hashes as on main before slice 3 (reference computed there)", () => {
    const slice2 = {
      outlet_id: "0D000000-0000-4000-8000-0000000000C1",
      config_version: 2,
      template_key: "slice1_visit",
      revision: 1,
      started_at: "2026-10-17T11:00:00Z",
      finished_at: "2026-10-17T11:25:00Z",
      start: { latitude: 52.23, longitude: 21.01, accuracy_m: 9 },
      finish: null,
      context: { outlet: { region: "north" } },
      answers: [
        { key: "display_ok", value: true },
        { key: "sku_price", product: "0D000000-0000-4000-8000-0000000000E1", value: 12.5 },
      ],
      photos: [
        {
          id: "0D000000-0000-4000-8000-0000000000F1",
          question_key: "shelf_photo_before",
          taken_at: "2026-10-17T11:02:00Z",
          source: "camera",
        },
      ],
    };
    expect(contentHash(lowerIds(slice2))).toBe(
      "47fa67b4f76487ef42c4d8c20eeacea42ac300ccb1ff9742ef5e09c283beab7c",
    );
  });
  test("a null of an older field stays content", () => {
    expect(contentHash(lowerIds({ ...body, start: null }))).not.toBe(contentHash(lowerIds(body)));
  });
});

describe("geofence (ADR-0040 п. 5)", () => {
  const at = { latitude: 52.23, longitude: 21.01 };
  const north = (m: number) => ({ latitude: 52.23 + m / 111_195.08, longitude: 21.01 });
  const outlet = (r: number | null) => ({ ...at, geofenceRadiusM: r });

  test("distanceMeters: haversine in metres", () => {
    expect(distanceMeters(at, at)).toBe(0);
    expect(distanceMeters(at, north(300))).toBeCloseTo(300, 0);
    // Warsaw — Berlin, about 517 km.
    expect(distanceMeters(at, { latitude: 52.52, longitude: 13.405 }) / 1000).toBeCloseTo(517, -1);
  });

  test("radius: outlet, then template, then 150 m; a distance equal to it is inside", () => {
    expect(geofence(north(120), outlet(100), { gps: { required: true, radius_m: 200 } })).toEqual({
      distanceM: 120,
      outsideGeofence: true,
    });
    expect(geofence(north(180), outlet(null), { gps: { required: false, radius_m: 200 } })).toEqual(
      {
        distanceM: 180,
        outsideGeofence: false,
      },
    );
    expect(geofence(north(160), outlet(null), {})).toEqual({
      distanceM: 160,
      outsideGeofence: true,
    });
    expect(geofence(north(DEFAULT_GEOFENCE_RADIUS_M), outlet(null), {})).toEqual({
      distanceM: DEFAULT_GEOFENCE_RADIUS_M,
      outsideGeofence: false,
    });
  });

  test("no start or no outlet coordinates: both empty", () => {
    const empty = { distanceM: null, outsideGeofence: null };
    expect(geofence(null, outlet(100), {})).toEqual(empty);
    expect(geofence(undefined, outlet(100), {})).toEqual(empty);
    expect(geofence(at, { latitude: null, longitude: 21, geofenceRadiusM: null }, {})).toEqual(
      empty,
    );
    expect(geofence(at, { latitude: 52, longitude: null, geofenceRadiusM: null }, {})).toEqual(
      empty,
    );
  });
});

test("durationFlag: short below min, long above max, none without bounds or a duration", () => {
  const template = { duration: { min_minutes: 5, max_minutes: 120 } };
  expect(durationFlag(template, 299)).toBe("short");
  expect(durationFlag(template, 300)).toBeNull();
  expect(durationFlag(template, 7200)).toBeNull();
  expect(durationFlag(template, 7201)).toBe("long");
  expect(durationFlag(template, null)).toBeNull();
  expect(durationFlag(template, undefined)).toBeNull();
  expect(durationFlag({}, 1)).toBeNull();
  expect(durationFlag({ duration: { max_minutes: 1 } }, 0)).toBeNull();
});

test("clockSkewFlagged: more than 10 minutes either way", () => {
  const received = new Date("2026-10-17T12:00:00Z");
  const off = (s: number) => new Date(received.getTime() + s * 1000);
  expect(clockSkewFlagged(off(CLOCK_SKEW_LIMIT_SECONDS), received)).toBe(false);
  expect(clockSkewFlagged(off(CLOCK_SKEW_LIMIT_SECONDS + 1), received)).toBe(true);
  expect(clockSkewFlagged(off(-CLOCK_SKEW_LIMIT_SECONDS - 1), received)).toBe(true);
});

test("correctionTime: the device time of the correction moved by the skew of the request", () => {
  const behindByADay = correctionTime(
    new Date("2026-10-17T07:59:00Z"),
    new Date("2026-10-17T08:00:00Z"),
    new Date("2026-10-18T08:00:00Z"),
  );
  expect(behindByADay).toEqual(new Date("2026-10-18T07:59:00Z"));
});

describe("isHeaderOnly (ADR-0040 п. 2)", () => {
  const header = { revision: 1, answers: [], photos: [] };
  test("revision 1 without answers, photos, context, finish or correction", () => {
    expect(isHeaderOnly(header)).toBe(true);
    expect(isHeaderOnly({ ...header, context: null, finish: null, finished_at: null })).toBe(true);
  });
  test.each([
    { revision: 2 },
    { answers: [{}] },
    { photos: [{}] },
    { context: {} },
    { finished_at: "2026-10-17T11:00:00Z" },
    { finish: { latitude: 1, longitude: 1 } },
    { corrected_at: "2026-10-17T11:00:00Z" },
  ])("not with %o", (change) => {
    expect(isHeaderOnly({ ...header, ...change })).toBe(false);
  });
});

describe("task results (ADR-0055)", () => {
  const TASK = "1B000000-0000-4000-8000-0000000000AA";
  const base = {
    outlet_id: U2,
    answers: [],
    photos: [{ id: U1, task_id: TASK, question_key: null }],
  };

  test("lowerIds: task ids of results and photos in lower case, null fields of a photo dropped", () => {
    const body = lowerIds({ ...base, task_results: [{ task_id: TASK, done: true }] });
    expect(body.task_results).toEqual([{ task_id: TASK.toLowerCase(), done: true }]);
    expect(body.photos).toEqual([{ id: U1.toLowerCase(), task_id: TASK.toLowerCase() }]);
  });

  test("no results (null, []) hash as the absent field", () => {
    const hash = contentHash(lowerIds({ ...base }));
    expect(contentHash(lowerIds({ ...base, task_results: null }))).toBe(hash);
    expect(contentHash(lowerIds({ ...base, task_results: [] }))).toBe(hash);
    expect(
      contentHash(lowerIds({ ...base, task_results: [{ task_id: TASK, done: false }] })),
    ).not.toBe(hash);
  });

  test("a cancelled visit with results is not header-only", () => {
    const header = { revision: 1, answers: [], photos: [] };
    expect(isHeaderOnly({ ...header, task_results: [] })).toBe(true);
    expect(isHeaderOnly({ ...header, task_results: [{}] })).toBe(false);
  });

  const t = (id: string, o: { assignee?: string; outlet?: string; photo?: boolean } = {}) => ({
    id,
    assigneeId: o.assignee ?? "me",
    outletId: o.outlet ?? "here",
    photoRequired: o.photo ?? false,
  });

  test("checkTaskResults: unknown, foreign or elsewhere — unknown_task", () => {
    const check = (tasks: ReturnType<typeof t>[]) =>
      checkTaskResults([{ task_id: "a", done: true }], [], tasks, "me", "here");
    expect(check([])).toBe("unknown_task");
    expect(check([t("a", { assignee: "other" })])).toBe("unknown_task");
    expect(check([t("a", { outlet: "there" })])).toBe("unknown_task");
    expect(check([t("a")])).toBeUndefined();
  });

  test("checkTaskResults: repeats, photo count and required photo — invalid_task_results", () => {
    const tasks = [t("a", { photo: true }), t("b")];
    const photos = (n: number, id = "a") =>
      Array.from({ length: n }, () => ({ task_id: id, source: "camera" as const }));
    const check = (
      results: { task_id: string; done: boolean }[],
      p: { task_id: string; source: "camera" | "gallery" }[],
    ) => checkTaskResults(results, p, tasks, "me", "here");
    expect(check([{ task_id: "a", done: true }], photos(1))).toBeUndefined();
    expect(check([{ task_id: "a", done: true }], photos(3))).toBeUndefined();
    expect(check([{ task_id: "a", done: true }], photos(4))).toBe("invalid_task_results");
    expect(check([{ task_id: "a", done: true }], [])).toBe("invalid_task_results");
    expect(check([{ task_id: "a", done: false }], [])).toBeUndefined();
    expect(
      check(
        [
          { task_id: "b", done: true },
          { task_id: "b", done: false },
        ],
        [],
      ),
    ).toBe("invalid_task_results");
    expect(check([{ task_id: "b", done: true }], photos(1, "a"))).toBe("invalid_task_results");
    expect(check([{ task_id: "a", done: true }], [{ task_id: "a", source: "gallery" }])).toBe(
      "invalid_task_results",
    );
  });

  test("serverStart: the device start moved by the skew of the request", () => {
    expect(
      serverStart(
        new Date("2026-10-15T11:00:00Z"),
        new Date("2026-10-15T12:00:00Z"),
        new Date("2026-10-17T12:00:00Z"),
      ),
    ).toEqual(new Date("2026-10-17T11:00:00Z"));
  });
});
