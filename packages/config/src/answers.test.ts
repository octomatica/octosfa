import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  type Answer,
  type AnswerContext,
  type AnswerError,
  type Attributes,
  type Product,
  parseVisitConfig,
  productSnapshot,
  slice1Unsupported,
  type Template,
  type VisitConfig,
  validateAnswers,
  withoutHidden,
} from "./index.ts";

// Shared fixtures (RFC-2 «Общие тест-фикстуры», ADR-0016, ADR-0025); sfa_config runs the same
// files.
const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures");
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(fixturesDir, path), "utf8"));

type AnswersFixture = {
  name: string;
  config: string;
  template: string;
  context?: { outlet?: Attributes; products?: (string | Product)[]; date?: string };
  answers: Answer[];
  expect: { errors: AnswerError[]; answers?: Answer[] };
};

const loadConfig = (path: string): VisitConfig => {
  const result = parseVisitConfig(readJson(path));
  if (!result.ok) throw new Error(`${path} must be a valid config`);
  return result.config;
};

const templateOf = (config: VisitConfig, key: string): Template => {
  const template = config.templates.find((t) => t.key === key);
  if (template === undefined) throw new Error(`no template ${key}`);
  return template;
};

/** The context of a fixture: one assortment, filtered into the snapshot of each per_product block. */
function contextOf(template: Template, fixture: AnswersFixture): AnswerContext {
  const outlet = fixture.context?.outlet ?? {};
  const assortment = (fixture.context?.products ?? []).map((p) =>
    typeof p === "string" ? { id: p, attrs: {} } : p,
  );
  const snapshots: Record<string, Product[]> = {};
  for (const block of template.blocks) {
    if (block.repeat.mode === "per_product") {
      snapshots[block.key] = productSnapshot(block.repeat, outlet, assortment);
    }
  }
  const date = fixture.context?.date;
  return date === undefined ? { outlet, snapshots } : { outlet, snapshots, date };
}

const answerFixtures = readdirSync(join(fixturesDir, "answers"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson(join("answers", f)) as AnswersFixture);

describe("answer fixtures", () => {
  test("are found: at least 50 beyond the 35 of slice 1 (task 2.2)", () => {
    expect(answerFixtures.length).toBeGreaterThanOrEqual(85);
  });

  test.each(answerFixtures.map((f) => [f.name, f] as const))("%s", (_, fixture) => {
    const template = templateOf(loadConfig(fixture.config), fixture.template);
    const context = contextOf(template, fixture);
    expect(validateAnswers(template, fixture.answers, context)).toEqual(fixture.expect.errors);
    if (fixture.expect.answers !== undefined) {
      expect(withoutHidden(template, fixture.answers, context)).toEqual(fixture.expect.answers);
    }
  });
});

describe("validateAnswers", () => {
  const types = templateOf(loadConfig("configs/answer_types.json"), "types");

  test("a relative date bound needs the visit date", () => {
    expect(() => validateAnswers(types, [{ key: "expiry", value: "2026-03-01" }])).toThrow(
      /needs the visit date/,
    );
    expect(() =>
      validateAnswers(types, [{ key: "expiry", value: "2026-03-01" }], { date: "2026-02-30" }),
    ).toThrow(/needs the visit date/);
  });

  test("an absolute date bound does not need the visit date", () => {
    expect(validateAnswers(types, [{ key: "delivered", value: "2026-06-01" }])).toEqual([]);
  });

  test("a relative bound of more days than any date has is always met", () => {
    const template: Template = {
      key: "t",
      title: "T",
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [
            { key: "d", type: "date", label: "D", min: "-9999999999d", max: "+9999999999d" },
          ],
        },
      ],
    };
    const context = { date: "2026-03-01" };
    expect(validateAnswers(template, [{ key: "d", value: "0001-01-01" }], context)).toEqual([]);
    expect(validateAnswers(template, [{ key: "d", value: "9999-12-31" }], context)).toEqual([]);
  });

  test("an absolute bound that is not a date is a broken config", () => {
    const template: Template = {
      key: "t",
      title: "T",
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [{ key: "d", type: "date", label: "D", min: "soon" }],
        },
      ],
    };
    expect(() => validateAnswers(template, [{ key: "d", value: "2026-01-01" }])).toThrow(
      /not a date/,
    );
  });

  test("a per_product block needs its snapshot; an empty one is given as []", () => {
    const perSku = templateOf(loadConfig("configs/answer_types.json"), "per_sku");
    expect(() => validateAnswers(perSku, [])).toThrow(/needs its SKU snapshot/);
    expect(() => withoutHidden(perSku, [])).toThrow(/needs its SKU snapshot/);
    const empty = { snapshots: { avail: [], promo: [], hyper_sku: [] } };
    expect(validateAnswers(perSku, [], empty)).toEqual([]);
  });

  test("an absolute bound that does not exist is a broken config", () => {
    const template: Template = {
      key: "t",
      title: "T",
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [{ key: "d", type: "date", label: "D", max: "2026-02-31" }],
        },
      ],
    };
    expect(() => validateAnswers(template, [{ key: "d", value: "2026-01-01" }])).toThrow(
      /not a date/,
    );
  });
});

describe("slice1Unsupported", () => {
  test("accepts the slice 1 visit", () => {
    expect(slice1Unsupported(loadConfig("configs/slice1_visit.json"))).toEqual([]);
  });

  test("names what the RFC-2 example uses beyond slice 1", () => {
    expect(slice1Unsupported(loadConfig("configs/standard_visit.json"))).toEqual([
      { path: "templates.0.blocks.1.repeat", feature: "per_product" },
      { path: "templates.0.blocks.1.questions.1.type", feature: "question_type" },
      { path: "templates.0.blocks.1.questions.1.visible_if", feature: "visible_if" },
      { path: "templates.0.blocks.1.questions.2.type", feature: "question_type" },
      { path: "templates.0.blocks.1.questions.2.visible_if", feature: "visible_if" },
      { path: "templates.0.blocks.2.visible_if", feature: "visible_if" },
      { path: "templates.0.blocks.2.questions.0.type", feature: "question_type" },
    ]);
  });

  test("rejects applies_to and gallery photos", () => {
    const config = loadConfig("configs/slice1_visit.json");
    const [template] = config.templates;
    const photo = template.blocks[0].questions[0];
    if (photo.type !== "photo") throw new Error("first question must be a photo");
    photo.allow_gallery = true;
    template.applies_to = { attr: "format", op: "eq", value: "hyper" };
    expect(slice1Unsupported(config)).toEqual([
      { path: "templates.0.applies_to", feature: "applies_to" },
      { path: "templates.0.blocks.0.questions.0.allow_gallery", feature: "allow_gallery" },
    ]);
  });
});
