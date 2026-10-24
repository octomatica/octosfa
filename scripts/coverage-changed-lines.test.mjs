import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changedLineCoverage,
  isGenerated,
  isSourceFile,
  parseDiff,
  parseLcov,
} from "./coverage-changed-lines.mjs";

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
    readSource: () => "",
  });
  assert.equal(r.percent, 100);
});

test("changed source file absent from lcov counts as uncovered (Dart and TS)", () => {
  const changed = parseDiff(
    [
      "+++ b/apps/mobile/packages/sfa_config/lib/new.dart",
      "@@ -0,0 +1,3 @@",
      "+// comment",
      "+",
      "+int f() => 1;",
      "+++ b/packages/config/src/new.ts",
      "@@ -0,0 +1,2 @@",
      "+export const a = 1;",
      "+export const b = 2;",
    ].join("\n"),
  );
  const sources = {
    "apps/mobile/packages/sfa_config/lib/new.dart": "// comment\n\nint f() => 1;\n",
    "packages/config/src/new.ts": "export const a = 1;\nexport const b = 2;\n",
  };
  const readSource = (p) => sources[p];
  const dart = changedLineCoverage({
    lcov: new Map(),
    changed,
    root: "apps/mobile/packages/sfa_config",
    cwd: "/repo",
    readSource,
  });
  assert.equal(dart.total, 1);
  assert.equal(dart.percent, 0);
  const ts = changedLineCoverage({
    lcov: new Map(),
    changed,
    root: "packages/config",
    cwd: "/repo",
    readSource,
  });
  assert.equal(ts.total, 2);
  assert.equal(ts.percent, 0);
});

test("generated Dart code is not counted, reported in lcov or not", () => {
  const changed = parseDiff(
    [
      "+++ b/apps/mobile/lib/db.g.dart",
      "@@ -0,0 +1,2 @@",
      "+int a() => 1;",
      "+int b() => 2;",
      "+++ b/apps/mobile/lib/api/generated/model.dart",
      "@@ -0,0 +1,2 @@",
      "+// GENERATED CODE - DO NOT MODIFY BY HAND",
      "+int c() => 3;",
      "+++ b/apps/mobile/lib/app.dart",
      "@@ -0,0 +1 @@",
      "+int d() => 4;",
    ].join("\n"),
  );
  const sources = {
    "apps/mobile/lib/db.g.dart": "int a() => 1;\nint b() => 2;\n",
    "apps/mobile/lib/api/generated/model.dart":
      "// GENERATED CODE - DO NOT MODIFY BY HAND\nint c() => 3;\n",
    "apps/mobile/lib/app.dart": "int d() => 4;\n",
  };
  const r = changedLineCoverage({
    lcov: new Map([
      [
        "lib/db.g.dart",
        new Map([
          [1, 0],
          [2, 0],
        ]),
      ],
      ["lib/app.dart", new Map([[1, 1]])],
    ]),
    changed,
    root: "apps/mobile",
    cwd: "/repo",
    readSource: (p) => sources[p],
  });
  assert.deepEqual([r.total, r.covered, r.uncovered], [1, 1, []]);
  assert.equal(isGenerated("pkg/lib/a.freezed.dart", ""), true);
  assert.equal(isGenerated("pkg/lib/a.dart", "// coverage:ignore-file\n"), false);
  assert.equal(isGenerated("pkg/src/a.ts", "// GENERATED CODE - DO NOT MODIFY BY HAND\n"), false);
});

test("isSourceFile excludes tests, typings and files outside the package", () => {
  assert.equal(isSourceFile("pkg/lib/a.dart", "pkg"), true);
  assert.equal(isSourceFile("pkg/test/a_test.dart", "pkg"), false);
  assert.equal(isSourceFile("pkg/src/a.test.ts", "pkg"), false);
  assert.equal(isSourceFile("pkg/src/a.d.ts", "pkg"), false);
  assert.equal(isSourceFile("pkg/src/test-setup.ts", "pkg"), false);
  assert.equal(isSourceFile("other/src/a.ts", "pkg"), false);
});

test("absolute SF paths are resolved against cwd", () => {
  const r = changedLineCoverage({
    lcov: parseLcov("SF:/repo/packages/config/src/a.ts\nDA:2,1\nend_of_record\n"),
    changed: parseDiff(diff),
    root: "packages/config",
    cwd: "/repo",
  });
  assert.equal(r.total, 1);
  assert.equal(r.covered, 1);
});

// --- CLI behaviour in a throwaway git repo ---
const script = fileURLToPath(new URL("./coverage-changed-lines.mjs", import.meta.url));

function makeRepo(lcovText) {
  const dir = mkdtempSync(join(tmpdir(), "cov-"));
  const git = (...a) => execFileSync("git", ["-C", dir, ...a], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "t@example.com");
  git("config", "user.name", "t");
  mkdirSync(join(dir, "pkg/src"), { recursive: true });
  writeFileSync(join(dir, "pkg/src/a.ts"), "export const x = 0;\n");
  git("add", "-A");
  git("commit", "-q", "-m", "base");
  writeFileSync(
    join(dir, "pkg/src/a.ts"),
    "export const x = 0;\nexport const y = 1;\nexport const z = 2;\n",
  );
  git("add", "-A");
  git("commit", "-q", "-m", "change");
  writeFileSync(join(dir, "lcov.info"), lcovText);
  return dir;
}

function cli(dir, extra) {
  return spawnSync(
    process.execPath,
    [script, "--lcov", "lcov.info", "--root", "pkg", "--base", "HEAD~1", ...extra],
    { cwd: dir, encoding: "utf8" },
  );
}

test("CLI: exact threshold boundary passes, just above fails", () => {
  // changed lines 2 and 3: one covered, one not -> exactly 50%
  const dir = makeRepo("SF:src/a.ts\nDA:2,1\nDA:3,0\nend_of_record\n");
  assert.equal(cli(dir, ["--threshold", "50"]).status, 0);
  const over = cli(dir, ["--threshold", "50.1"]);
  assert.equal(over.status, 1);
  assert.match(over.stderr, /src\/a\.ts:3/);
});

test("CLI: invalid threshold and missing args are errors", () => {
  const dir = makeRepo("SF:src/a.ts\nDA:2,1\nend_of_record\n");
  for (const bad of ["abc", "NaN", "-1", "101", ""]) {
    assert.equal(cli(dir, ["--threshold", bad]).status, 2, `threshold '${bad}'`);
  }
  const noArgs = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8" });
  assert.equal(noArgs.status, 2);
  assert.match(noArgs.stderr, /missing --lcov/);
});

test("CLI: changed source file missing from lcov fails the gate", () => {
  const dir = makeRepo("SF:src/other.ts\nDA:1,1\nend_of_record\n");
  const r = cli(dir, ["--threshold", "80"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /file not loaded by tests/);
});
