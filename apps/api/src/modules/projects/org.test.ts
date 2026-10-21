// Cycle check of the org structure (ADR-0051 п. 5): a supervisor from the member's own subtree.
import { expect, test } from "vitest";
import { closesCycle } from "./org.ts";

// top ← mid ← low ← worker; other has no supervisor.
const tree = new Map<string, string | null>([
  ["top", null],
  ["mid", "top"],
  ["low", "mid"],
  ["worker", "low"],
  ["other", null],
]);

test("a supervisor below the member closes a cycle, at any depth", () => {
  expect(closesCycle(tree, "top", "mid")).toBe(true);
  expect(closesCycle(tree, "top", "low")).toBe(true);
  expect(closesCycle(tree, "mid", "worker")).toBe(true);
  expect(closesCycle(tree, "worker", "worker")).toBe(true);
});

test("a supervisor above or beside the member does not", () => {
  expect(closesCycle(tree, "low", "top")).toBe(false);
  expect(closesCycle(tree, "worker", "mid")).toBe(false);
  expect(closesCycle(tree, "other", "low")).toBe(false);
  expect(closesCycle(tree, "mid", "other")).toBe(false);
  // Someone not in the map (no supervisor known): no cycle.
  expect(closesCycle(tree, "mid", "stranger")).toBe(false);
});

test("broken data with a loop above the member ends the walk", () => {
  const loop = new Map<string, string | null>([
    ["a", "b"],
    ["b", "a"],
    ["m", null],
  ]);
  expect(closesCycle(loop, "m", "a")).toBe(false);
});
