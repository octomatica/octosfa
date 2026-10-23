import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  type Catalog,
  checkPublication,
  conditionIssues,
  PUBLISH_ISSUE_CODES,
  type PublishLocale,
  parseVisitConfig,
  publishTexts,
  type VisitConfig,
} from "./index.ts";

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

  test("every question type, per-product blocks, conditions and gallery photos are published", () => {
    // The slice 1 restriction (ADR-0015) is lifted in task 2.15: the app renders all of RFC-2.
    expect(issuesOf(readJson("configs/standard_visit.json"))).toEqual([]);
    expect(issuesOf(readJson("configs/answer_types.json"))).toEqual([]);
    const doc = slice1();
    doc.templates[0].applies_to = { attr: "channel", op: "eq", value: "hyper" };
    doc.templates[0].blocks[0].questions[0].allow_gallery = true;
    expect(issuesOf(doc)).toEqual([]);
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
    ]);
  });
});

type PublishFixture = {
  name: string;
  template?: unknown;
  config?: string;
  catalog?: { outlet_attributes: string[]; product_attributes: string[]; product_lists: string[] };
  expect: { issues: { path: string; code: string }[] };
};

const publishFixtures = readdirSync(join(fixturesDir, "publish"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((file) => ({ file, fixture: readJson(`publish/${file}`) as PublishFixture }));

const catalogOf = (c: PublishFixture["catalog"]): Catalog | undefined =>
  c === undefined
    ? undefined
    : {
        outletAttributes: c.outlet_attributes,
        productAttributes: c.product_attributes,
        productLists: c.product_lists,
      };

const documentOf = (f: PublishFixture): unknown =>
  f.config !== undefined
    ? readJson(f.config)
    : {
        schema_version: 1,
        config_version: 1,
        published_at: "2026-10-19T10:00:00Z",
        currency: "EUR",
        templates: [f.template],
      };

// Publication fixtures (RFC-2 «Общие тест-фикстуры», ADR-0026): server only, sfa_config does not
// publish.
describe("publication fixtures", () => {
  test("at least 25 invalid configs", () => {
    expect(publishFixtures.filter((f) => f.file.startsWith("invalid-")).length).toBeGreaterThan(24);
  });

  test.each(publishFixtures)("$file", ({ file, fixture }) => {
    const result = checkPublication(documentOf(fixture), [], {
      catalog: catalogOf(fixture.catalog),
    });
    const issues = result.ok ? [] : result.issues;
    expect(
      issues.map(({ path, code }) => ({ path, code })),
      fixture.name,
    ).toEqual(fixture.expect.issues);
    expect(file.startsWith("valid-")).toBe(fixture.expect.issues.length === 0);
    for (const issue of issues) expect(issue.message).not.toBe("");
  });

  // ADR-0094 п. 7: the same codes and paths in Russian, every text translated.
  test.each(publishFixtures)("$file in Russian", ({ fixture }) => {
    const check = (locale: PublishLocale) => {
      const result = checkPublication(documentOf(fixture), [], {
        catalog: catalogOf(fixture.catalog),
        locale,
      });
      return result.ok ? [] : result.issues;
    };
    const english = check("en");
    const russian = check("ru");
    expect(russian.map(({ path, code }) => ({ path, code }))).toEqual(
      english.map(({ path, code }) => ({ path, code })),
    );
    russian.forEach((issue, i) => {
      expect(issue.message).toMatch(/[а-яё]/i);
      expect(issue.message).not.toBe(english[i]?.message);
    });
  });
});

describe("checkPublication: conditions", () => {
  const catalog: Catalog = {
    outletAttributes: ["format"],
    productAttributes: [],
    productLists: [],
  };
  const withCondition = (visible_if: unknown) => {
    const doc = slice1();
    doc.templates[0].blocks[2].questions[0].visible_if = visible_if;
    return doc;
  };

  test("messages say what to do", () => {
    const check = (visible_if: unknown) => {
      const result = checkPublication(withCondition(visible_if), [], { catalog });
      return result.ok ? [] : result.issues.map((i) => i.message);
    };
    expect(check({ q: "display_ok", op: "gt", value: true })).toEqual([
      "gt does not apply to a boolean question: use eq, neq, in, nin, answered, not_answered",
    ]);
    expect(check({ attr: "format", op: "in", value: ["a", 1] })).toEqual([
      "Value 1 at 1 does not fit an attribute (a string): expected a string",
    ]);
    expect(check({ attr: "size", op: "eq", value: "x" })).toEqual([
      'No outlet attribute "size" in the project',
    ]);
    expect(check({ q: "checks", op: "answered" })).toEqual([
      '"checks" is a block, a condition reads only questions',
    ]);
    expect(check({ q: "promo_photo", op: "answered" })).toEqual([
      '"promo_photo" is not above this condition: a condition reads only earlier questions',
    ]);
  });

  test("a condition reads only its own template; its issues follow key issues", () => {
    const doc = slice1();
    doc.templates[1].blocks[0].questions[0].visible_if = { q: "display_ok", op: "eq", value: true };
    doc.templates[0].blocks[2].questions[0].key = "display_ok";
    doc.templates[0].blocks[2].questions[0].visible_if = {
      q: "display_ok",
      op: "contains",
      value: ["a"],
    };
    const result = checkPublication(doc, []);
    expect(result.ok ? [] : result.issues.map(({ path, code }) => ({ path, code }))).toEqual([
      { path: "templates.0.blocks.2.questions.0.key", code: "duplicate_key" },
      // A repeated key reads the first question with it, which stands above.
      { path: "templates.0.blocks.2.questions.0.visible_if.op", code: "operator_not_allowed" },
      { path: "templates.1.blocks.0.questions.0.visible_if.q", code: "unknown_question" },
    ]);
  });

  test("a list for a one-value operator suggests in or nin only where they apply", () => {
    const doc = slice1();
    doc.templates[0].blocks[1].questions[0] = {
      key: "tags",
      type: "multiselect",
      label: "Tags",
      options: [{ key: "a", label: "A" }],
    };
    doc.templates[0].blocks[2].questions[0].visible_if = {
      q: "tags",
      op: "contains",
      value: ["a"],
    };
    const result = checkPublication(doc, []);
    expect(result.ok ? [] : result.issues.map((i) => i.message)).toEqual([
      "contains takes one value, not a list",
    ]);
  });

  test("a select literal names the options it expects", () => {
    const doc = slice1();
    doc.templates[0].blocks[1].questions[0] = {
      key: "reason",
      type: "select",
      label: "Reason",
      options: [
        { key: "a", label: "A" },
        { key: "b", label: "B" },
      ],
    };
    doc.templates[0].blocks[2].questions[0].visible_if = { q: "reason", op: "eq", value: "c" };
    const result = checkPublication(doc, []);
    expect(result.ok ? [] : result.issues.map((i) => i.message)).toEqual([
      'Value "c" does not fit a select question: expected an option key of the question (a, b)',
    ]);
  });

  test("the API gets every code for its 422 schema", () => {
    expect(PUBLISH_ISSUE_CODES).toContain("forward_reference");
    expect(new Set(PUBLISH_ISSUE_CODES).size).toBe(PUBLISH_ISSUE_CODES.length);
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

// ADR-0094 п. 7: the text of every issue in both languages; the checks pass only the values.
describe("publishTexts", () => {
  const all = (locale: PublishLocale) => {
    const t = publishTexts(locale);
    return [
      t.duplicateKey("a", "template", "templates.0.key"),
      t.duplicateKey("a", "template_member", "templates.0.blocks.0.key"),
      t.duplicateKey("a", "option", "templates.0.blocks.0.questions.0.options.0.key"),
      t.keyTypeChanged("a", "block", 1),
      t.keyTypeChanged("a", "number", 2),
      t.keyTypeMismatch("a", "block", "templates.0.blocks.0.key"),
      t.keyTypeMismatch("a", "select", "templates.0.blocks.0.questions.0.key"),
      t.schemaVersion(2, 1),
      t.takesNoValue("answered"),
      t.operatorNotAllowed("gt", "text", ["eq", "neq"]),
      t.operatorNotAllowed("gt", "attribute", ["eq"]),
      t.needsList("in"),
      t.itemDoesNotFit("x", 0, "number", { kind: "decimal" }),
      t.needsValue("eq"),
      t.oneValue("eq", true),
      t.oneValue("contains", false),
      t.valueDoesNotFit(1, "boolean", { kind: "boolean" }),
      t.valueDoesNotFit(1, "date", { kind: "date" }),
      t.valueDoesNotFit(1, "attribute", { kind: "string" }),
      t.valueDoesNotFit("c", "select", { kind: "option", options: ["a", "b"] }),
      t.valueDoesNotFit("c", "future_type", { kind: "string" }),
      t.readsNoAnswers("applies_to"),
      t.readsNoAnswers("product_filter"),
      t.isBlock("b"),
      t.noQuestion("q"),
      t.perProduct("q"),
      t.notAbove("q"),
      t.noOutletAttribute("format"),
      t.readsNoSkuAttributes("block"),
      t.readsNoSkuAttributes("question"),
      t.noSkuAttribute("segment"),
      t.noProductList("core"),
      t.notExistingDate("2026-02-31"),
      t.oneOf(["a", "b"]),
    ];
  };

  test("English by default", () => {
    expect(publishTexts()).toBe(publishTexts("en"));
    expect(all("en")).toContain('Key "a" is already used by another template at templates.0.key');
  });

  test("every text has a Russian version", () => {
    const english = all("en");
    all("ru").forEach((text, i) => {
      expect(text).toMatch(/[а-яё]/i);
      expect(text).not.toBe(english[i]);
    });
    expect(all("ru")).toContain(
      "Значение 1 не подходит к вопросу типа «да/нет»: ожидается true или false",
    );
  });

  test("conditionIssues and parseVisitConfig take the language", () => {
    const config = parsed(slice1());
    const block = config.templates[0]?.blocks[0];
    if (block === undefined) throw new Error("must have a block");
    block.visible_if = { q: "missing", op: "answered" };
    expect(conditionIssues(config, undefined, "ru")[0]?.message).toBe(
      'В этом шаблоне нет вопроса "missing"',
    );
    const doc = slice1();
    doc.templates[0].key = "Bad Key";
    const result = parseVisitConfig(doc, "ru");
    expect(result.ok ? [] : result.issues.map((i) => i.message)).toEqual([
      "Неверная строка: должна соответствовать шаблону /^[a-z][a-z0-9_]*$/",
    ]);
  });
});
