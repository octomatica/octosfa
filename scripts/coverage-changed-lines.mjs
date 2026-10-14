#!/usr/bin/env node
// Gate 4 (RFC-3): coverage of lines changed by a PR.
//
// Usage:
//   node scripts/coverage-changed-lines.mjs --lcov <file> --root <package dir> --threshold <pct> --base <git ref>
//
// `--lcov` is a package-level lcov report (paths inside it are relative to `--root`).
// Only lines that are both changed (git diff base...HEAD) and instrumented count.
// No changed instrumented lines -> pass.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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

/** Compute covered/total over changed, instrumented lines. */
export function changedLineCoverage({ lcov, changed, root, cwd = process.cwd() }) {
  let total = 0;
  let covered = 0;
  const uncovered = [];
  for (const [sf, lines] of lcov) {
    const abs = isAbsolute(sf) ? sf : resolve(cwd, root, sf);
    const repoPath = relative(cwd, abs).split("\\").join(posix.sep);
    const changedLines = changed.get(repoPath);
    if (!changedLines) continue;
    for (const [n, hits] of lines) {
      if (!changedLines.has(n)) continue;
      total += 1;
      if (hits > 0) covered += 1;
      else uncovered.push(`${repoPath}:${n}`);
    }
  }
  return { total, covered, uncovered, percent: total === 0 ? 100 : (covered / total) * 100 };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) out[argv[i].replace(/^--/, "")] = argv[i + 1];
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  for (const k of ["lcov", "root", "threshold", "base"]) {
    if (!args[k]) {
      console.error(`missing --${k}`);
      process.exit(2);
    }
  }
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
  const threshold = Number(args.threshold);
  const summary = `${args.root}: changed-line coverage ${result.percent.toFixed(1)}% (${result.covered}/${result.total}), required ${threshold}%`;
  if (result.percent < threshold) {
    console.error(`FAIL ${summary}`);
    for (const u of result.uncovered) console.error(`  uncovered: ${u}`);
    process.exit(1);
  }
  console.log(`ok   ${summary}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
