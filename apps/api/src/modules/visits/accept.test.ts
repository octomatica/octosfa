// Pure parts of visit acceptance (ADR-0017): normalisation, hash, local date, photo key and the
// photo ↔ answer check.
import { parseVisitConfig, type Template } from "@sfa/config";
import { describe, expect, test } from "vitest";
import {
  canonicalJson,
  contentHash,
  localDate,
  lowerIds,
  photoKey,
  photosMatchAnswers,
} from "./accept.ts";

const U1 = "0F000000-0000-4000-8000-0000000000AA";
const U2 = "0f000000-0000-4000-8000-0000000000bb";

describe("lowerIds", () => {
  test("lower-cases the outlet, the photo ids and their mentions in answers, nothing else", () => {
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
        { key: "SKU", product: text, value: 1 },
      ],
      photos: [
        { id: U1.toLowerCase(), question_key: "photo" },
        { id: U2, question_key: "photo" },
      ],
    });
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

describe("photosMatchAnswers", () => {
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
        ],
      },
    ],
  });
  if (!parsed.ok) throw new Error("fixture config does not parse");
  const template = parsed.config.templates[0] as Template;
  const answers = [
    { key: "cam", value: [U2] },
    { key: "gal", value: [U1] },
    { key: "ok", value: true },
  ];
  const cam = { id: U2, question_key: "cam", source: "camera" as const };
  const gal = { id: U1, question_key: "gal", source: "gallery" as const };

  test("metadata and answers name the same photos", () => {
    expect(photosMatchAnswers(template, answers, [gal, cam])).toBe(true);
    expect(photosMatchAnswers(template, [{ key: "ok", value: true }], [])).toBe(true);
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
  ])("%s: false", (_name, a, p) => {
    expect(photosMatchAnswers(template, a, p)).toBe(false);
  });
});
