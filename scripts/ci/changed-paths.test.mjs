// Path filters of CI (scripts/ci/changed-paths.sh) on a throwaway git repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("changed-paths.sh", import.meta.url));

// Commits `files` on top of an empty base commit and returns the parsed outputs of the script.
function filters(files) {
  const dir = mkdtempSync(join(tmpdir(), "changed-paths-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    git("init", "-q");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
    const base = git("rev-parse", "HEAD").trim();
    for (const file of files) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), "x\n");
    }
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "change");
    const out = execFileSync(script, [base], { cwd: dir, encoding: "utf8" });
    return Object.fromEntries(
      out
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const none = {
  ts: "false",
  dart: "false",
  db: "false",
  e2e: "false",
  mobile_it: "false",
  staging: "false",
};

test("markdown only (CLAUDE.md of a package, docs) triggers no job", () => {
  assert.deepEqual(
    filters(["apps/api/CLAUDE.md", "docs/rfc/0001-offline-sync.md", "README.md"]),
    none,
  );
});

test("API code triggers the jobs that run against the API", () => {
  assert.deepEqual(filters(["apps/api/src/main.ts", "apps/api/CLAUDE.md"]), {
    ...none,
    ts: "true",
    e2e: "true",
    mobile_it: "true",
    staging: "true",
  });
});

test("mobile code triggers dart and mobile-it only", () => {
  assert.deepEqual(filters(["apps/mobile/lib/main.dart"]), {
    ...none,
    dart: "true",
    mobile_it: "true",
  });
});
