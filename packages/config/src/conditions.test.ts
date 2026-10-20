import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import {
  type Answer,
  type Attributes,
  type ConditionAttributes,
  computeVisibility,
  conditionAttributes,
  type Product,
  parseVisitConfig,
  productSnapshot,
  type Template,
  templateApplies,
  visibilityKey,
} from "./index.ts";

// Shared fixtures (RFC-2 «Общие тест-фикстуры»); sfa_config runs the same files.
const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures");
const readJson = (path: string): unknown =>
  JSON.parse(readFileSync(join(fixturesDir, path), "utf8"));

type ConditionsFixture = {
  name: string;
  config?: string;
  template: string | Template;
  context?: { outlet?: Attributes; products?: (string | Product)[] };
  answers: Answer[];
  expect: {
    applies?: boolean;
    snapshot?: Record<string, string[]>;
    visible?: Record<string, boolean>;
  };
};

/** The fixture template, checked by the schema of the contract (defaults filled in). */
function templateOf(fixture: ConditionsFixture): Template {
  const document =
    fixture.config === undefined
      ? {
          schema_version: 1,
          config_version: 1,
          published_at: "2026-10-14T10:00:00Z",
          currency: "PLN",
          templates: [fixture.template],
        }
      : readJson(fixture.config);
  const result = parseVisitConfig(document);
  if (!result.ok) throw new Error(`${fixture.name}: the template must be valid`);
  const key = typeof fixture.template === "string" ? fixture.template : fixture.template.key;
  const template = result.config.templates.find((t) => t.key === key);
  if (template === undefined) throw new Error(`no template ${key}`);
  return template;
}

const conditionFixtures = readdirSync(join(fixturesDir, "conditions"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => readJson(join("conditions", f)) as ConditionsFixture);

describe("condition fixtures", () => {
  test("are found: at least 70 (RFC-2 minimum coverage, task 2.1)", () => {
    expect(conditionFixtures.length).toBeGreaterThanOrEqual(70);
  });

  test.each(conditionFixtures.map((f) => [f.name, f] as const))("%s", (_, fixture) => {
    const template = templateOf(fixture);
    const outlet = fixture.context?.outlet ?? {};
    // The RFC-2 example gives SKU by id only: a SKU without attributes.
    const assortment = (fixture.context?.products ?? []).map((p) =>
      typeof p === "string" ? { id: p, attrs: {} } : p,
    );
    const snapshots: Record<string, Product[]> = {};
    for (const block of template.blocks) {
      if (block.repeat.mode === "per_product") {
        snapshots[block.key] = productSnapshot(block.repeat, outlet, assortment);
      }
    }
    const { applies, snapshot, visible } = fixture.expect;
    expect(applies ?? snapshot ?? visible).toBeDefined();

    if (applies !== undefined) expect(templateApplies(template, outlet)).toBe(applies);
    for (const [block, ids] of Object.entries(snapshot ?? {})) {
      expect(snapshots[block]?.map((p) => p.id)).toEqual(ids);
    }
    if (visible !== undefined) {
      const actual = computeVisibility(template, { outlet, snapshots, answers: fixture.answers });
      const listed = Object.fromEntries(Object.keys(visible).map((k) => [k, actual[k]]));
      expect(listed).toEqual(visible);
    }
  });
});

describe("computeVisibility", () => {
  const template: Template = {
    key: "t",
    title: "T",
    blocks: [
      {
        key: "avail",
        title: "Availability",
        repeat: { mode: "per_product", product_list: "core" },
        questions: [{ key: "on_shelf", type: "boolean", label: "On shelf?" }],
      },
    ],
  };

  test("gives every block and question an entry, per SKU in a per_product block", () => {
    const products = [
      { id: "sku_1", attrs: {} },
      { id: "sku_2", attrs: {} },
    ];
    expect(
      computeVisibility(template, { outlet: {}, snapshots: { avail: products }, answers: [] }),
    ).toEqual({ avail: true, "on_shelf@sku_1": true, "on_shelf@sku_2": true });
  });

  test("a per_product block without a snapshot has no SKU", () => {
    expect(computeVisibility(template, { outlet: {}, snapshots: {}, answers: [] })).toEqual({
      avail: true,
    });
  });
});

test("visibilityKey", () => {
  expect(visibilityKey("q")).toBe("q");
  expect(visibilityKey("q", null)).toBe("q");
  expect(visibilityKey("q", "sku_1")).toBe("q@sku_1");
});

type AttributesFixture = {
  name: string;
  config?: string;
  template: string | Template;
  expect: ConditionAttributes;
};

const attributeFixtures = readdirSync(join(fixturesDir, "attributes"))
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => readJson(join("attributes", f)) as AttributesFixture);

describe("attribute fixtures (ADR-0027 п. 1)", () => {
  test("are found", () => {
    expect(attributeFixtures.length).toBeGreaterThanOrEqual(8);
  });

  test.each(attributeFixtures.map((f) => [f.name, f] as const))("%s", (_, fixture) => {
    const template = templateOf({ ...fixture, answers: [], expect: {} });
    expect(conditionAttributes(template)).toEqual(fixture.expect);
  });
});
