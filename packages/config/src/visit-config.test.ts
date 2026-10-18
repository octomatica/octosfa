import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { MAX_SCHEMA_VERSION, parseVisitConfig } from "./index.ts";

// Shared fixtures (RFC-2 «Общие тест-фикстуры»); sfa_config runs the same files.
const fixturesDir = resolve(import.meta.dirname, "../../../contracts/fixtures");
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

type SchemaFixture = {
  name: string;
  config?: string;
  document?: unknown;
  expect: { valid: boolean; device_parses: boolean };
};

const schemaFixtures = readdirSync(join(fixturesDir, "schema"))
  .filter((f) => f.endsWith(".json"))
  .map((f) => readJson(join(fixturesDir, "schema", f)) as SchemaFixture);

const documentOf = (f: SchemaFixture): unknown =>
  f.config === undefined ? f.document : readJson(join(fixturesDir, f.config));

describe("schema fixtures", () => {
  test("are found", () => {
    expect(schemaFixtures.length).toBeGreaterThan(0);
  });

  test.each(schemaFixtures.map((f) => [f.name, f] as const))("%s", (_, fixture) => {
    const result = parseVisitConfig(documentOf(fixture));
    expect(result.ok).toBe(fixture.expect.valid);
  });
});

describe("parseVisitConfig", () => {
  const standard = readJson(join(fixturesDir, "configs/standard_visit.json"));

  test("fills in schema defaults", () => {
    const fixture = readJson(join(fixturesDir, "schema/valid-minimal.json")) as SchemaFixture;
    const result = parseVisitConfig(fixture.document);
    if (!result.ok) throw new Error("valid-minimal must parse");
    const template = result.config.templates[0];
    expect(template.allow_unplanned).toBe(false);
    expect(template.blocks[0].required).toBe(false);
    expect(template.blocks[0].questions[0]).toEqual({
      key: "q1",
      type: "boolean",
      label: "Q",
      required: false,
    });
  });

  test("round-trips the RFC-2 example through JSON", () => {
    const first = parseVisitConfig(standard);
    if (!first.ok) throw new Error("standard_visit must parse");
    // Parsing only adds schema defaults: everything in the source is kept as written.
    expect(first.config).toMatchObject(standard as object);
    expect(first.config.templates[0].blocks[1]?.repeat).toEqual({
      mode: "per_product",
      product_list: "core_assortment",
    });
    const second = parseVisitConfig(JSON.parse(JSON.stringify(first.config)));
    expect(second).toEqual(first);
  });

  test("reports where a document is wrong", () => {
    const result = parseVisitConfig({ ...(standard as object), currency: "pln" });
    expect(result).toEqual({
      ok: false,
      issues: [expect.objectContaining({ path: "currency" })],
    });
  });

  test("knows schema version 1", () => {
    expect(MAX_SCHEMA_VERSION).toBe(1);
  });
});
