import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { ANSWER_ERROR_CODES, answerErrorSchema, answerSchema } from "./index.ts";

const repo = resolve(import.meta.dirname, "../../..");
const fixturesDir = join(repo, "contracts/fixtures/answers");
const fixtures = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".json"))
  .map(
    (f) =>
      JSON.parse(readFileSync(join(fixturesDir, f), "utf8")) as {
        name: string;
        answers: unknown[];
        expect: { errors: unknown[] };
      },
  );

/** Codes in the full table «Коды ошибок» of ADR-0025: the first column, in order. */
function adrCodes(): string[] {
  const adr = readFileSync(join(repo, "docs/adr/0025-answer-validation-all-types.md"), "utf8");
  const table = adr.slice(adr.indexOf("**7. Коды ошибок**"));
  const rows = table.slice(0, table.indexOf("\n\n", table.indexOf("| Код |")));
  return [...rows.matchAll(/^\| `([a-z_]+)` \|/gm)].map((m) => m[1] ?? "");
}

describe("answer contract (contracts/visit-answers.schema.json)", () => {
  test("error codes are exactly those of ADR-0025, in its order", () => {
    expect(adrCodes()).toHaveLength(12);
    expect([...ANSWER_ERROR_CODES]).toEqual(adrCodes());
  });

  test.each(fixtures.map((f) => [f.name, f] as const))("fixture %s fits the contract", (_, f) => {
    for (const answer of f.answers) expect(answerSchema.safeParse(answer).success).toBe(true);
    for (const error of f.expect.errors) {
      expect(answerErrorSchema.safeParse(error).success).toBe(true);
    }
  });

  test("an answer needs a key and has no other fields; product may be null", () => {
    expect(answerSchema.safeParse({ key: "q", product: null, value: [1, { a: 2 }] }).success).toBe(
      true,
    );
    expect(answerSchema.safeParse({ value: true }).success).toBe(false);
    expect(answerSchema.safeParse({ key: "", value: true }).success).toBe(false);
    expect(answerSchema.safeParse({ key: "q", value: true, extra: 1 }).success).toBe(false);
    expect(answerSchema.safeParse({ key: "q", product: 5 }).success).toBe(false);
  });

  test("an error has a known code", () => {
    expect(answerErrorSchema.safeParse({ key: "q", code: "required" }).success).toBe(true);
    expect(answerErrorSchema.safeParse({ key: "q", code: "nope" }).success).toBe(false);
  });
});
