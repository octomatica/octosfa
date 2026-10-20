// Keys from text, unique keys, typed-key errors, published keys (task 2.9, RFC-2 «Правила ключей»);
// question parameters as in the visit-config schema of @sfa/config.
import { visitConfigJsonSchema } from "@sfa/config";
import { describe, expect, test } from "vitest";
import { KEY_MAX_LENGTH, keyError, publishedKeys, slugKey, uniqueKey } from "./keys";
import {
  COMMON_QUESTION_FIELDS,
  hasOptions,
  isQuestionType,
  paramError,
  QUESTION_PARAMS,
  QUESTION_TYPES,
} from "./question-types";

describe("slugKey", () => {
  test.each([
    ["Shelf photo (before)", "shelf_photo_before"],
    ["  Цена / Prix réduit ", "prix_reduit"],
    ["Café crème", "cafe_creme"],
    ["2nd facing", "question_2nd_facing"],
    ["!!!", "question"],
    ["", "question"],
  ])("%j → %s", (text, key) => {
    expect(slugKey(text, "question")).toBe(key);
  });

  test("at most 64 characters, no trailing _", () => {
    const key = slugKey(`${"a".repeat(63)} b`, "question");
    expect(key).toBe("a".repeat(63));
    expect(slugKey("x".repeat(100), "q")).toHaveLength(KEY_MAX_LENGTH);
  });
});

describe("uniqueKey", () => {
  test("the first free suffix, within 64 characters", () => {
    expect(uniqueKey("price", new Set())).toBe("price");
    expect(uniqueKey("price", new Set(["price", "price_2"]))).toBe("price_3");
    const long = "p".repeat(64);
    expect(uniqueKey(long, new Set([long]))).toBe(`${"p".repeat(62)}_2`);
  });
});

describe("keyError", () => {
  test.each([
    ["", "Enter a key"],
    ["Price", "Lowercase letters, digits and _, starting with a letter"],
    ["1st", "Lowercase letters, digits and _, starting with a letter"],
    ["a".repeat(65), "At most 64 characters"],
    ["taken", "This key is already used here"],
  ])("%j", (key, message) => {
    expect(keyError(key, new Set(["taken"]))).toBe(message);
  });

  test("a good key", () => {
    expect(keyError("shelf_price_2", new Set(["taken"]))).toBeUndefined();
  });
});

describe("publishedKeys", () => {
  test("keys of templates, blocks, questions and options of every version", () => {
    const v1 = {
      templates: [
        {
          key: "visit",
          blocks: [
            {
              key: "b",
              questions: [
                { key: "reason", options: [{ key: "no_stock" }, { label: "no key" }] },
                { key: "plain" },
                { label: "no key", options: [{ key: "lost" }] },
              ],
            },
          ],
        },
      ],
    };
    const v2 = { templates: [{ key: "other", blocks: "broken" }, 1] };
    const published = publishedKeys([v1, v2, null, "x"]);
    expect([...published.keys].sort()).toEqual(["b", "other", "plain", "reason", "visit"]);
    expect(published.options).toEqual(new Map([["reason", new Set(["no_stock"])]]));
  });
});

describe("question types follow the schema", () => {
  const defs = visitConfigJsonSchema.$defs as unknown as Record<
    string,
    { properties: Record<string, { const?: string }> }
  >;
  const questionDefs = Object.values(defs).filter((d) => d.properties?.type?.const !== undefined);

  test("every type of the schema, no other", () => {
    expect(QUESTION_TYPES.map((t) => t.type).sort()).toEqual(
      questionDefs.map((d) => d.properties.type?.const).sort(),
    );
  });

  test.each(questionDefs.map((d) => [d.properties.type?.const ?? "", d] as const))(
    "%s: the parameters are the fields of the schema beyond the common ones",
    (type, def) => {
      const fields = Object.keys(def.properties).filter(
        (f) => !(COMMON_QUESTION_FIELDS as readonly string[]).includes(f) && f !== "options",
      );
      expect(
        QUESTION_PARAMS[type as keyof typeof QUESTION_PARAMS].map((p) => p.name).sort(),
      ).toEqual(fields.sort());
      expect(hasOptions(type)).toBe("options" in def.properties);
      for (const common of COMMON_QUESTION_FIELDS) expect(def.properties).toHaveProperty(common);
    },
  );

  test("isQuestionType", () => {
    expect(isQuestionType("photo")).toBe(true);
    expect(isQuestionType("rating")).toBe(false);
  });

  test("decimal and date bound patterns", () => {
    expect(paramError("decimal", "12.50")).toBeUndefined();
    expect(paramError("decimal", "")).toBeUndefined();
    expect(paramError("decimal", "12,5")).toBe("A decimal number, e.g. 12.50");
    expect(paramError("date_bound", "-30d")).toBeUndefined();
    expect(paramError("date_bound", "2026-10-01")).toBeUndefined();
    expect(paramError("date_bound", "yesterday")).toBe("A date YYYY-MM-DD or -30d");
    expect(paramError("string", "anything")).toBeUndefined();
  });
});
