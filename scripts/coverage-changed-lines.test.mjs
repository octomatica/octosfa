import assert from "node:assert/strict";
import { test } from "node:test";
import { changedLineCoverage, parseDiff, parseLcov } from "./coverage-changed-lines.mjs";

const diff = [
  "diff --git a/packages/config/src/a.ts b/packages/config/src/a.ts",
  "--- a/packages/config/src/a.ts",
  "+++ b/packages/config/src/a.ts",
  "@@ -1,0 +2,2 @@",
  "+x",
  "+y",
  "@@ -9 +11 @@",
  "+z",
  "--- a/old.ts",
  "+++ /dev/null",
  "@@ -1,3 +0,0 @@",
].join("\n");

test("parseDiff collects added lines per file and ignores deletions", () => {
  const changed = parseDiff(diff);
  assert.deepEqual(
    [...changed.get("packages/config/src/a.ts")].sort((a, b) => a - b),
    [2, 3, 11],
  );
  assert.equal(changed.has("old.ts"), false);
});

test("parseLcov reads DA entries per source file", () => {
  const lcov = parseLcov("SF:src/a.ts\nDA:2,1\nDA:3,0\nend_of_record\n");
  assert.deepEqual(
    [...lcov.get("src/a.ts")],
    [
      [2, 1],
      [3, 0],
    ],
  );
});

test("changedLineCoverage counts only changed instrumented lines", () => {
  const lcov = parseLcov("SF:src/a.ts\nDA:1,0\nDA:2,1\nDA:3,0\nend_of_record\n");
  const r = changedLineCoverage({
    lcov,
    changed: parseDiff(diff),
    root: "packages/config",
    cwd: "/repo",
  });
  assert.equal(r.total, 2);
  assert.equal(r.covered, 1);
  assert.equal(r.percent, 50);
  assert.deepEqual(r.uncovered, ["packages/config/src/a.ts:3"]);
});

test("no changed instrumented lines passes", () => {
  const r = changedLineCoverage({
    lcov: parseLcov("SF:src/b.ts\nDA:1,0\nend_of_record\n"),
    changed: parseDiff(diff),
    root: "packages/config",
    cwd: "/repo",
  });
  assert.equal(r.percent, 100);
});
