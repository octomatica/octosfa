import type { Template } from "@sfa/config";
import { describe, expect, test } from "vitest";
import { fromDocument } from "./document";
import { looseConfig } from "./loose-config";
import {
  answerOf,
  type Outlet,
  type OutletAssortment,
  outletAttributes,
  type ProjectProduct,
  previewVisit,
  productAttributes,
  projectCatalog,
  setAnswer,
  usedAttributes,
} from "./preview";

const outlet = (code: string, extra: Partial<Outlet> = {}): Outlet => ({
  id: `id-${code}`,
  external_code: code,
  name: `Shop ${code}`,
  public_name: null,
  address: null,
  city: "Warsaw",
  region: null,
  chain: "",
  channel: null,
  latitude: null,
  longitude: null,
  geofence_radius_m: null,
  timezone: "Europe/Warsaw",
  attributes: {},
  active: true,
  assignees: [],
  ...extra,
});

const product = (code: string, brand: string | null, attributes = {}): ProjectProduct => ({
  id: `p-${code}`,
  external_code: code,
  name: `SKU ${code}`,
  brand,
  category: null,
  weight_kg: "0",
  vat_rate: null,
  attributes,
  active: true,
});

describe("context of the preview (ADR-0026 п. 1–2)", () => {
  test("standard fields with a value plus attributes", () => {
    expect(outletAttributes(outlet("A", { attributes: { format: "hyper" } }))).toEqual({
      city: "Warsaw",
      format: "hyper",
    });
    expect(productAttributes(product("1", "Acme", { size: "1l" }))).toEqual({
      brand: "Acme",
      size: "1l",
    });
  });

  test("the catalog: extra names, values of every attribute, names the draft uses", () => {
    const catalog = projectCatalog(
      [
        outlet("A", { attributes: { format: "super" } }),
        outlet("B", { city: "Kyiv", attributes: { format: "hyper", zone: "n" } }),
      ],
      [product("1", "Acme", { size: "1l" }), product("2", null)],
      { outlet: ["legacy", "city"], product: ["pack"] },
    );
    expect(catalog.outletAttributes).toEqual(["format", "legacy", "zone"]);
    expect(catalog.productAttributes).toEqual(["pack", "size"]);
    expect(catalog.outletValues.get("format")).toEqual(["hyper", "super"]);
    expect(catalog.outletValues.get("city")).toEqual(["Kyiv", "Warsaw"]);
    expect(catalog.productValues.get("brand")).toEqual(["Acme"]);
    expect(projectCatalog([], []).outletAttributes).toEqual([]);
  });
});

const template = (): Template =>
  ({
    key: "visit",
    title: "Visit",
    applies_to: { attr: "format", op: "in", value: ["super", "hyper"] },
    blocks: [
      {
        key: "general",
        title: "General",
        required: true,
        repeat: { mode: "single" },
        questions: [
          { key: "promo", type: "boolean", label: "Promo?", required: true },
          {
            key: "period",
            type: "daterange",
            label: "Period",
            required: false,
            visible_if: { q: "promo", op: "eq", value: true },
          },
        ],
      },
      {
        key: "shelf",
        title: "Shelf",
        required: false,
        visible_if: { attr: "format", op: "eq", value: "hyper" },
        repeat: {
          mode: "per_product",
          product_list: "core",
          product_filter: { product_attr: "brand", op: "eq", value: "Acme" },
        },
        questions: [
          { key: "on_shelf", type: "boolean", label: "On shelf?", required: true },
          {
            key: "why",
            type: "text",
            label: "Why?",
            required: false,
            visible_if: { q: "on_shelf", op: "eq", value: false },
          },
        ],
      },
    ],
  }) as Template;

const assortment: OutletAssortment[] = [
  {
    list: { id: "l1", key: "core", name: "Core", kind: "matrix", active: true },
    products: [product("1", "Acme"), product("2", "Other")],
  },
];

describe("previewVisit", () => {
  test("S2-4: the block by the outlet format, the question by the answer", () => {
    const hyper = outletAttributes(outlet("H", { attributes: { format: "hyper" } }));
    let answers = setAnswer([], "promo", null, true);
    let r = previewVisit(template(), hyper, assortment, answers);
    if (!r.ok) throw new Error();
    expect(r.applies).toBe(true);
    expect(r.visibility).toMatchObject({ general: true, period: true, shelf: true });
    expect(r.snapshots.shelf?.map((p) => p.code)).toEqual(["1"]);
    expect(r.visibility["why@p-1"]).toBe(false);

    answers = setAnswer(answers, "on_shelf", "p-1", false);
    answers = setAnswer(answers, "promo", null, false);
    expect(answerOf(answers, "promo", null)).toBe(false);
    expect(answerOf(answers, "on_shelf", null)).toBeUndefined();
    r = previewVisit(template(), hyper, assortment, answers);
    if (!r.ok) throw new Error();
    expect(r.visibility).toMatchObject({ period: false, "why@p-1": true });
    expect(setAnswer(answers, "promo", null, undefined).map((a) => a.key)).toEqual(["on_shelf"]);

    const none = previewVisit(template(), {}, [], []);
    expect(none).toMatchObject({ ok: true, applies: false, snapshots: { shelf: [] } });
  });

  test("a condition the evaluator cannot read", () => {
    const t = template();
    (t.blocks[0] as { visible_if?: unknown }).visible_if = { all: 5 };
    expect(previewVisit(t, {}, [], [])).toEqual({ ok: false });
  });
});

describe("looseConfig", () => {
  test("defaults for what a draft may miss; positions stay", () => {
    const doc = fromDocument({
      currency: "EUR",
      templates: [
        {
          key: "t",
          applies_to: "bad",
          blocks: [
            {
              key: "b",
              visible_if: [1],
              questions: [
                { label: "No key", type: "weird", visible_if: { q: "x", op: "answered" } },
                { key: "s", label: " ", type: "select", options: [{ key: "a" }, 3] },
                { key: "n", label: "N", type: "number", required: true, visible_if: 2 },
              ],
            },
            { key: "p", repeat: { mode: "per_product", product_filter: { attr: "x" } } },
            { key: "q", repeat: "single" },
          ],
        },
      ],
    });
    if (!doc) throw new Error();
    const config = looseConfig(doc);
    expect(config.currency).toBe("EUR");
    const [t] = config.templates;
    expect(t).not.toHaveProperty("applies_to");
    expect(t?.blocks[0]).not.toHaveProperty("visible_if");
    expect(t?.blocks[0]?.questions).toEqual([
      {
        key: "",
        label: "No key",
        type: "photo",
        required: false,
        visible_if: { q: "x", op: "answered" },
      },
      { key: "s", label: "s", type: "select", required: false, options: [{ key: "a", label: "" }] },
      { key: "n", label: "N", type: "number", required: true },
    ]);
    expect(t?.blocks[1]?.repeat).toEqual({
      mode: "per_product",
      product_list: "",
      product_filter: { attr: "x" },
    });
    expect(t?.blocks[2]?.repeat).toEqual({ mode: "single" });
    expect(usedAttributes(config)).toEqual({ outlet: ["x"], product: [] });
    expect(usedAttributes(looseConfig({ root: {}, templates: [] }))).toEqual({
      outlet: [],
      product: [],
    });
  });

  test("usedAttributes reads every place and nesting", () => {
    const config = { templates: [template()] } as never;
    expect(usedAttributes(config)).toEqual({ outlet: ["format"], product: ["brand"] });
    const t = template();
    (t.blocks[0]?.questions[1] as { visible_if?: unknown }).visible_if = {
      any: [
        { not: { attr: "zone", op: "answered" } },
        { all: [{ product_attr: "size", op: "answered" }] },
      ],
    };
    expect(usedAttributes({ templates: [t] } as never)).toEqual({
      outlet: ["format", "zone"],
      product: ["size", "brand"],
    });
  });
});
