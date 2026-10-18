import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { checkPublication, parseVisitConfig, type VisitConfig } from "./index.ts";

const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures");
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(fixturesDir, path), "utf8"));

// biome-ignore lint/suspicious/noExplicitAny: tests edit raw documents freely
type Doc = any;
const slice1 = (): Doc => readJson("configs/slice1_visit.json");
const parsed = (document: unknown): VisitConfig => {
  const result = parseVisitConfig(document);
  if (!result.ok) throw new Error("must parse");
  return result.config;
};
const issuesOf = (document: unknown, previous: { version: number; config: VisitConfig }[] = []) => {
  const result = checkPublication(document, previous);
  return result.ok ? [] : result.issues;
};

describe("checkPublication", () => {
  test("accepts the slice 1 visit and fills in defaults", () => {
    const result = checkPublication(slice1(), []);
    if (!result.ok) throw new Error(JSON.stringify(result.issues));
    expect(result.config.templates[0].allow_unplanned).toBe(false);
  });

  test("accepts the same document again as a later version", () => {
    expect(issuesOf(slice1(), [{ version: 1, config: parsed(slice1()) }])).toEqual([]);
  });

  test("a schema failure returns only schema issues", () => {
    const doc = slice1();
    doc.templates[0].key = "Bad Key";
    doc.templates[0].blocks[1].questions[0].type = "money";
    expect(issuesOf(doc)).toEqual([
      {
        path: "templates.0.key",
        code: "schema",
        message: "Invalid string: must match pattern /^[a-z][a-z0-9_]*$/",
      },
    ]);
  });

  test("rejects a schema_version newer than the server", () => {
    const doc = slice1();
    doc.schema_version = 2;
    expect(issuesOf(doc)).toEqual([
      {
        path: "schema_version",
        code: "schema_version",
        message: "schema_version 2 is not supported: the highest is 1",
      },
    ]);
  });

  test("keys are unique among templates and inside a template, blocks and questions together", () => {
    const doc = slice1();
    doc.templates[1].key = "slice1_visit";
    doc.templates[0].blocks[1].questions[1].key = "display_ok";
    doc.templates[0].blocks[2].key = "promo_present";
    expect(issuesOf(doc).map(({ path, code }) => ({ path, code }))).toEqual([
      { path: "templates.0.blocks.1.questions.1.key", code: "duplicate_key" },
      { path: "templates.0.blocks.2.questions.0.key", code: "duplicate_key" },
      { path: "templates.1.key", code: "duplicate_key" },
    ]);
    expect(issuesOf(doc)[0]?.message).toBe(
      'Key "display_ok" is already used by a block or question of this template at templates.0.blocks.1.questions.0.key',
    );
  });

  test("the same key in two templates is fine with the same type", () => {
    const doc = slice1();
    doc.templates[1].blocks[0].questions[0].key = "shelf_photo_before";
    expect(issuesOf(doc)).toEqual([]);
  });

  test("the same key in two templates must have the same type", () => {
    const doc = slice1();
    doc.templates[1].blocks[0].questions[0].key = "display_ok";
    doc.templates[1].blocks[0].key = "promo_photo";
    expect(issuesOf(doc)).toEqual([
      {
        path: "templates.1.blocks.0.questions.0.key",
        code: "key_type_mismatch",
        message:
          'Key "display_ok" is a boolean question at templates.0.blocks.1.questions.0.key; the same key in another template must be the same type',
      },
      {
        path: "templates.1.blocks.0.key",
        code: "key_type_mismatch",
        message:
          'Key "promo_photo" is a photo question at templates.0.blocks.2.questions.1.key; the same key in another template must be the same type',
      },
    ]);
  });

  test("a key never changes its type against any earlier version", () => {
    const v1 = slice1();
    const v2 = slice1();
    v2.templates[0].blocks[1].questions[0].key = "renamed_display";
    const v3 = slice1();
    v3.templates[0].blocks[1].questions[0] = {
      key: "promo_present",
      type: "photo",
      label: "Was boolean in v1",
    };
    v3.templates[0].blocks[2].questions = [v3.templates[0].blocks[2].questions[1]];
    v3.templates[0].blocks[3].key = "display_ok";
    const previous = [
      { version: 2, config: parsed(v2) },
      { version: 1, config: parsed(v1) },
    ];
    expect(issuesOf(v3, previous)).toEqual([
      {
        path: "templates.0.blocks.1.questions.0.key",
        code: "key_type_changed",
        message:
          'Key "promo_present" was a boolean question in version 1; a key never changes its type, use a new key',
      },
      {
        path: "templates.0.blocks.3.key",
        code: "key_type_changed",
        message:
          'Key "display_ok" was a boolean question in version 1; a key never changes its type, use a new key',
      },
    ]);
  });

  test("a block key is a kind of its own", () => {
    const doc = slice1();
    doc.templates[0].blocks[0].key = "old_question";
    const before = slice1();
    before.templates[1].blocks[0].questions[0].key = "old_question";
    expect(issuesOf(doc, [{ version: 1, config: parsed(before) }])[0]?.message).toBe(
      'Key "old_question" was a photo question in version 1; a key never changes its type, use a new key',
    );
    const asBlock = slice1();
    asBlock.templates[0].blocks[0].questions[0].key = "checks_photo";
    const blockBefore = slice1();
    blockBefore.templates[0].blocks[0].key = "checks_photo";
    blockBefore.templates[0].blocks[0].questions[0].key = "other";
    expect(issuesOf(asBlock, [{ version: 1, config: parsed(blockBefore) }])[0]?.message).toBe(
      'Key "checks_photo" was a block in version 1; a key never changes its type, use a new key',
    );
  });

  test("names everything beyond slice 1", () => {
    const doc = readJson("configs/standard_visit.json") as Doc;
    expect(issuesOf(doc).map(({ path, message }) => `${path}: ${message}`)).toEqual([
      "templates.0.blocks.1.repeat: Blocks per product are not supported yet: use a single block",
      "templates.0.blocks.1.questions.1.type: Only boolean and photo questions can be published for now",
      "templates.0.blocks.1.questions.1.visible_if: Conditions (visible_if) are not supported yet",
      "templates.0.blocks.1.questions.2.type: Only boolean and photo questions can be published for now",
      "templates.0.blocks.1.questions.2.visible_if: Conditions (visible_if) are not supported yet",
      "templates.0.blocks.2.visible_if: Conditions (visible_if) are not supported yet",
      "templates.0.blocks.2.questions.0.type: Only boolean and photo questions can be published for now",
    ]);
  });

  test("applies_to and gallery photos are not published", () => {
    const doc = slice1();
    doc.templates[0].applies_to = { attr: "channel", op: "eq", value: "hyper" };
    doc.templates[0].blocks[0].questions[0].allow_gallery = true;
    expect(issuesOf(doc).map((i) => i.message)).toEqual([
      "Template conditions (applies_to) are not supported yet",
      "Photos from the gallery are not supported yet: camera only",
    ]);
  });

  test("option keys of a select are unique", () => {
    const doc = slice1();
    doc.templates[0].blocks[1].questions[0] = {
      key: "reason",
      type: "select",
      label: "Reason",
      options: [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
        { key: "a", label: "A again" },
      ],
    };
    expect(issuesOf(doc).map(({ path, code }) => ({ path, code }))).toEqual([
      { path: "templates.0.blocks.1.questions.0.options.2.key", code: "duplicate_key" },
      { path: "templates.0.blocks.1.questions.0.type", code: "unsupported" },
    ]);
  });
});

describe("parseVisitConfig: readable union issues", () => {
  test("an unknown question type lists the known ones", () => {
    const doc = slice1();
    doc.templates[0].blocks[0].questions[0].type = "nope";
    const result = parseVisitConfig(doc);
    expect(result.ok ? [] : result.issues).toEqual([
      {
        path: "templates.0.blocks.0.questions.0.type",
        message:
          'Invalid option: expected one of "boolean"|"number"|"money"|"text"|"select"|"multiselect"|"photo"|"date"|"daterange"',
      },
    ]);
  });

  test("an issue inside a known question type is said for that type only", () => {
    const doc = slice1();
    doc.templates[0].blocks[0].questions[0].min_count = "x";
    const result = parseVisitConfig(doc);
    expect(result.ok ? [] : result.issues).toEqual([
      {
        path: "templates.0.blocks.0.questions.0.min_count",
        message: "Invalid input: expected number, received string",
      },
    ]);
  });

  test("a condition without a matching branch is said for the closest one", () => {
    const doc = slice1();
    doc.templates[0].blocks[2].visible_if = { q: "display_ok", op: "bad" };
    const result = parseVisitConfig(doc);
    expect(result.ok ? [] : result.issues.map((i) => i.path)).toEqual([
      "templates.0.blocks.2.visible_if.op",
    ]);
  });
});
