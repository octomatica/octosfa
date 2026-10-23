import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { CLOSE_REASONS, clientFrameSchema, serverFrameSchema } from "./index.ts";

const repo = resolve(import.meta.dirname, "../../..");
const fixturesDir = join(repo, "contracts/fixtures/realtime");
const fixtures = readdirSync(fixturesDir)
  .filter((f) => f.endsWith(".json"))
  .map(
    (f) =>
      JSON.parse(readFileSync(join(fixturesDir, f), "utf8")) as {
        name: string;
        side: "client" | "server";
        frame: unknown;
        expect: { valid: boolean };
      },
  );

describe("realtime contract (contracts/chat-realtime.schema.json)", () => {
  test.each(fixtures.map((f) => [f.name, f] as const))("fixture: %s", (_, f) => {
    const schema = f.side === "client" ? clientFrameSchema : serverFrameSchema;
    expect(schema.safeParse(f.frame).success).toBe(f.expect.valid);
  });

  test("a frame of one side is not a frame of the other", () => {
    expect(serverFrameSchema.safeParse({ type: "ping" }).success).toBe(false);
    expect(clientFrameSchema.safeParse({ type: "pong" }).success).toBe(false);
  });

  test("close reasons are those the server uses", () => {
    expect(CLOSE_REASONS).toEqual([
      "bad_message",
      "unauthorized",
      "token_expired",
      "not_allowed",
      "messenger_disabled",
      "not_found",
      "auth_timeout",
      "restart",
    ]);
  });
});
