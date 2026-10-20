// Pure parts of visit acceptance (ADR-0017, ADR-0027): normalisation, hash, local date, photo key,
// the visit context and the photo ↔ answer check.
import { parseVisitConfig, type Template } from "@sfa/config";
import { describe, expect, test } from "vitest";
import {
  canonicalJson,
  checkContext,
  contentHash,
  localDate,
  lowerIds,
  photoKey,
  photoProducts,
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
