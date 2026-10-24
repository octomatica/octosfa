import { describe, expect, test } from "vitest";
import {
  brandKey,
  MAX_REQUEST_PHOTOS,
  normalizeRecognition,
  parseRecognitionResponse,
  type RecognitionRequest,
  type RecognitionResponse,
  recognitionRequestSchema,
  shelfRecognitionResultSchema,
} from "./index.ts";

const P1 = "6f1b8f0e-3c1a-4e0a-9a51-2a1e1d6d0001";
const P2 = "6f1b8f0e-3c1a-4e0a-9a51-2a1e1d6d0002";
const P3 = "6f1b8f0e-3c1a-4e0a-9a51-2a1e1d6d0003";

const request = (patch: Partial<RecognitionRequest> = {}): RecognitionRequest => ({
  request_id: "6f1b8f0e-3c1a-4e0a-9a51-2a1e1d6d00aa",
  category: "Soft drinks",
  own_brands: ["Fanta", "Sprite"],
  competitor_brands: ["Pepsi", "Coca-Cola"],
  photos: [
    { photo_id: P1, content_type: "image/jpeg" },
    { photo_id: P2, content_type: "image/jpeg" },
  ],
  ...patch,
});

const response = (patch: Partial<RecognitionResponse> = {}): RecognitionResponse => ({
  status: "ok",
  brands: [],
  other_facings: 0,
  photos: [],
  model: "model-1",
  ...patch,
});

describe("contract", () => {
  test("a request of the worker passes the schema, a broken one does not", () => {
    expect(recognitionRequestSchema.safeParse(request()).success).toBe(true);
    expect(recognitionRequestSchema.safeParse(request({ category: null })).success).toBe(true);
    for (const broken of [
      { ...request(), request_id: "not-a-uuid" },
      { ...request(), photos: [{ photo_id: P1, content_type: "image/png" }] },
      { ...request(), own_brands: [""] },
      { ...request(), extra: true },
    ]) {
      expect(recognitionRequestSchema.safeParse(broken).success).toBe(false);
    }
    expect(MAX_REQUEST_PHOTOS).toBe(10);
  });

  test("a provider's answer is checked; issues name paths, not values", () => {
    const good = response({
      brands: [{ brand: "Fanta", facings: 4 }],
      photos: [{ photo_id: P1, usable: false, issues: ["blurry"] }],
      prompt_version: "v1",
    });
    expect(parseRecognitionResponse(good)).toEqual({ ok: true, response: good });
    const bad = parseRecognitionResponse({
      ...good,
      status: "great",
      brands: [{ brand: "secret brand", facings: -1 }],
    });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(bad.issues).toEqual(expect.arrayContaining(["status: invalid_value"]));
    expect(bad.issues.some((i) => i.startsWith("brands.0.facings"))).toBe(true);
    expect(bad.issues.join(" ")).not.toContain("secret brand");
    expect(parseRecognitionResponse(null)).toEqual({ ok: false, issues: ["(root): invalid_type"] });
    expect(
      parseRecognitionResponse({ ...good, photos: [{ photo_id: P1, usable: true, issues: ["x"] }] })
        .ok,
    ).toBe(false);
  });
});

describe("brandKey", () => {
  test("spellings of one brand meet, other brands do not", () => {
    expect(
      new Set(["Coca-Cola", "coca cola", "COCA‑COLA", "Coca_Cola.", "ｃｏｃａ-cola"].map(brandKey)),
    ).toEqual(new Set(["cocacola"]));
    expect(brandKey("Dr Pepper's")).toBe("drpeppers");
    expect(brandKey("Pepsi")).not.toBe(brandKey("Pepsi Max"));
  });
});

describe("normalizeRecognition", () => {
  test("brands of the request in its spelling, unknown ones go to other, repeats add up", () => {
    const { status, result } = normalizeRecognition(
      request(),
      response({
        brands: [
          { brand: "FANTA", facings: 5 },
          { brand: "fanta ", facings: 2 },
          { brand: "coca cola", facings: 6 },
          { brand: "Mirinda", facings: 3 },
        ],
        other_facings: 1,
      }),
    );
    expect(status).toBe("ok");
    expect(result).toEqual({
      brands: [
        { brand: "Fanta", kind: "own", facings: 7 },
        { brand: "Sprite", kind: "own", facings: 0 },
        { brand: "Pepsi", kind: "competitor", facings: 0 },
        { brand: "Coca-Cola", kind: "competitor", facings: 6 },
      ],
      other_facings: 4,
      total_facings: 17,
      photos: [
        { photo_id: P1, usable: true, issues: [] },
        { photo_id: P2, usable: true, issues: [] },
      ],
    });
    expect(shelfRecognitionResultSchema.safeParse(result).success).toBe(true);
  });

  test("an own brand named as a competitor too stays own, once", () => {
    const { result } = normalizeRecognition(
      request({ own_brands: ["Fanta"], competitor_brands: ["fanta", "Pepsi"] }),
      response({ brands: [{ brand: "Fanta", facings: 2 }] }),
    );
    expect(result.brands).toEqual([
      { brand: "Fanta", kind: "own", facings: 2 },
      { brand: "Pepsi", kind: "competitor", facings: 0 },
    ]);
  });

  test("an unusable photo makes the result partial; photos outside the request are ignored", () => {
    const { status, result } = normalizeRecognition(
      request(),
      response({
        photos: [
          { photo_id: P2, usable: false, issues: ["glare", "cropped"] },
          { photo_id: P3, usable: false, issues: ["not_shelf"] },
        ],
      }),
    );
    expect(status).toBe("partial");
    expect(result.photos).toEqual([
      { photo_id: P1, usable: true, issues: [] },
      { photo_id: P2, usable: false, issues: ["glare", "cropped"] },
    ]);
  });

  test("photos not sent follow as unusable and make the result partial", () => {
    const { status, result } = normalizeRecognition(
      request({ photos: [{ photo_id: P1, content_type: "image/jpeg" }] }),
      response({ status: "ok" }),
      [
        { photo_id: P2, issue: "not_uploaded" },
        { photo_id: P3, issue: "file_missing" },
      ],
    );
    expect(status).toBe("partial");
    expect(result.photos.slice(1)).toEqual([
      { photo_id: P2, usable: false, issues: ["not_uploaded"] },
      { photo_id: P3, usable: false, issues: ["file_missing"] },
    ]);
  });

  test("no usable photo is bad_photo, whatever the provider said; its own bad_photo stays", () => {
    expect(
      normalizeRecognition(
        request({ photos: [{ photo_id: P1, content_type: "image/jpeg" }] }),
        response({ status: "ok", photos: [{ photo_id: P1, usable: false, issues: ["blurry"] }] }),
      ).status,
    ).toBe("bad_photo");
    expect(normalizeRecognition(request(), response({ status: "bad_photo" })).status).toBe(
      "bad_photo",
    );
    expect(normalizeRecognition(request(), response({ status: "partial" })).status).toBe("partial");
  });
});
