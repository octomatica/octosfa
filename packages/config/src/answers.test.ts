import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  type Answer,
  type AnswerError,
  parseVisitConfig,
  slice1Unsupported,
  type Template,
  type VisitConfig,
  validateAnswers,
} from "./index.ts";

// Shared fixtures (RFC-2 «Общие тест-фикстуры», ADR-0016); sfa_config runs the same files.
const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures");
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(fixturesDir, path), "utf8"));

type AnswersFixture = {
  name: string;
  config: string;
  template: string;
  answers: Answer[];
  expect: { errors: AnswerError[] };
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

const answerFixtures = readdirSync(join(fixturesDir, "answers"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson(join("answers", f)) as AnswersFixture);

describe("answer fixtures", () => {
  test("are found", () => {
    expect(answerFixtures.length).toBeGreaterThan(0);
  });

  test.each(answerFixtures.map((f) => [f.name, f] as const))("%s", (_, fixture) => {
    const template = templateOf(loadConfig(fixture.config), fixture.template);
    expect(validateAnswers(template, fixture.answers)).toEqual(fixture.expect.errors);
  });
});

describe("validateAnswers", () => {
  const standard = loadConfig("configs/standard_visit.json");

  test("refuses constructs that slice 1 does not support yet", () => {
    expect(() => validateAnswers(templateOf(standard, "standard_visit"), [])).toThrow(
      /not supported yet/,
    );
  });

  test("refuses a question type that slice 1 does not support yet", () => {
    const template: Template = {
      key: "t",
      title: "T",
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [{ key: "q", type: "text", label: "Q" }],
        },
      ],
    };
    expect(() => validateAnswers(template, [{ key: "q", value: "x" }])).toThrow(/text/);
  });

  test("refuses visible_if on a question", () => {
    const template: Template = {
      key: "t",
      title: "T",
      blocks: [
        {
          key: "b",
          title: "B",
          repeat: { mode: "single" },
          questions: [
            { key: "q", type: "boolean", label: "Q", visible_if: { attr: "a", op: "answered" } },
          ],
        },
      ],
    };
    expect(() => validateAnswers(template, [])).toThrow(/visible_if/);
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
