#!/usr/bin/env node
// Gate 4 (RFC-3): coverage of lines changed by a PR.
//
// Usage:
//   node scripts/coverage-changed-lines.mjs --lcov <file> --root <package dir> --threshold <pct> --base <git ref>
//
// `--lcov` is a package-level lcov report (paths inside it are relative to `--root`).
// Only lines that are both changed (git diff base...HEAD) and instrumented count.
// Source files (lib/**.dart, src/**.ts) that changed but are absent from the report were never
// loaded by tests (Dart reports only loaded libraries): their changed code lines count as uncovered.
// Generated Dart code is not counted: build_runner outputs (*.g.dart, *.freezed.dart) and Dart
// files with the generator header `GENERATED CODE - DO NOT MODIFY BY HAND` (Dart leaves them out of
// lcov when they also say `coverage:ignore-file`). A hand-written marker alone does not exempt code.
// No changed code lines -> pass.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, posix, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** Parse `git diff -U0` output into Map<repo-relative path, Set<added line number>>. */
export function parseDiff(diff) {
  const changed = new Map();
  let current = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      current = line === "+++ /dev/null" ? null : line.slice(4).replace(/^b\//, "");
      if (current && !changed.has(current)) changed.set(current, new Set());
    } else if (line.startsWith("@@") && current) {
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < count; i++) changed.get(current).add(start + i);
    }
  }
  return changed;
}

/** Parse lcov into Map<path as written, Map<line, hits>>. */
export function parseLcov(text) {
  const files = new Map();
  let lines = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("SF:")) {
      lines = new Map();
      files.set(line.slice(3), lines);
    } else if (line.startsWith("DA:") && lines) {
      const [n, hits] = line.slice(3).split(",");
      lines.set(Number(n), Number(hits));
    }
  }
  return files;
}

const toRepoPath = (sf, root, cwd) =>
  relative(cwd, isAbsolute(sf) ? sf : resolve(cwd, root, sf))
    .split("\\")
    .join(posix.sep);

/** Is this repo path production source that coverage must account for? */
export function isSourceFile(repoPath, root) {
  const rel = posix.relative(root, repoPath);
  if (rel.startsWith("..")) return false;
  if (/^lib\/.+\.dart$/.test(rel)) return !/\.(g|freezed)\.dart$/.test(rel);
  // Test setup files are test code too: vitest configs leave them out of coverage.
  if (/^src\/.+\.tsx?$/.test(rel))
    return !/\.(test|spec)\.tsx?$|\.d\.ts$|\/test-setup\.tsx?$/.test(rel);
  return false;
}

/** Generated code, which the gate does not count (see the header). */
export function isGenerated(repoPath, source) {
  if (!repoPath.endsWith(".dart")) return false;
  return (
    /\.(g|freezed)\.dart$/.test(repoPath) ||
    /^\/\/ GENERATED CODE - DO NOT MODIFY BY HAND$/m.test(source)
  );
}

/** Blank lines and comment-only lines carry no executable code. */
const isCodeLine = (text) => {
  const t = text.trim();
  return t !== "" && !t.startsWith("//") && !t.startsWith("/*") && !t.startsWith("*");
};

/** Compute covered/total over changed lines (instrumented ones + code of files missing from lcov). */
export function changedLineCoverage({
  lcov,
  changed,
  root,
  cwd = process.cwd(),
  readSource = (repoPath) => readFileSync(resolve(cwd, repoPath), "utf8"),
}) {
  let total = 0;
  let covered = 0;
  const uncovered = [];
  const reported = new Set();
  const sourceOf = (repoPath) => {
    try {
      return readSource(repoPath);
    } catch {
      return undefined; // deleted or unreadable
    }
  };
  for (const [sf, lines] of lcov) {
    const repoPath = toRepoPath(sf, root, cwd);
    reported.add(repoPath);
    const changedLines = changed.get(repoPath);
    if (!changedLines || isGenerated(repoPath, sourceOf(repoPath) ?? "")) continue;
    for (const [n, hits] of lines) {
      if (!changedLines.has(n)) continue;
      total += 1;
      if (hits > 0) covered += 1;
      else uncovered.push(`${repoPath}:${n}`);
    }
  }
  for (const [repoPath, changedLines] of changed) {
    if (reported.has(repoPath) || !isSourceFile(repoPath, root)) continue;
    const text = sourceOf(repoPath);
    if (text === undefined || isGenerated(repoPath, text)) continue; // nothing to cover
    const source = text.split("\n");
    for (const n of changedLines) {
      if (!isCodeLine(source[n - 1] ?? "")) continue;
      total += 1;
      uncovered.push(`${repoPath}:${n} (file not loaded by tests)`);
    }
  }
  return { total, covered, uncovered, percent: total === 0 ? 100 : (covered / total) * 100 };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, "")] = argv[i + 1];
  return out;
}

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(2);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const k of ["lcov", "root", "threshold", "base"]) {
    if (!args[k]) fail(`missing --${k}`);
  }
  const threshold = Number(args.threshold);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100) {
    fail(`--threshold must be a number in [0, 100], got '${args.threshold}'`);
  }
  if (!existsSync(args.lcov)) fail(`lcov file not found: ${args.lcov}`);
  const diff = execFileSync(
    "git",
    ["diff", "-U0", "--no-color", "--no-ext-diff", `${args.base}...HEAD`, "--", args.root],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  const result = changedLineCoverage({
    lcov: parseLcov(readFileSync(args.lcov, "utf8")),
    changed: parseDiff(diff),
    root: args.root,
  });
  const summary = `${args.root}: changed-line coverage ${result.percent.toFixed(1)}% (${result.covered}/${result.total}), required ${threshold}%`;
  if (result.percent < threshold) {
    console.error(`FAIL ${summary}`);
    for (const u of result.uncovered) console.error(`  uncovered: ${u}`);
    process.exit(1);
  }
  console.log(`ok   ${summary}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
