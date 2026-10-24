import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { PUSH_CHANNELS, pushDataSchema } from "./index.ts";

const repo = resolve(import.meta.dirname, "../../..");
const fixturesDir = join(repo, "contracts/fixtures/push");
const fixtures = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".json"))
  .map(
    (f) =>
      JSON.parse(readFileSync(join(fixturesDir, f), "utf8")) as {
        name: string;
        data: unknown;
        expect: { valid: boolean };
      },
  );

describe("push contract (contracts/push.schema.json)", () => {
  test.each(fixtures.map((f) => [f.name, f] as const))("fixture: %s", (_, f) => {
    expect(pushDataSchema.safeParse(f.data).success).toBe(f.expect.valid);
  });

  test("channels are those the worker uses", () => {
    expect(PUSH_CHANNELS).toEqual(["tasks", "messages", "announcements"]);
  });
});
