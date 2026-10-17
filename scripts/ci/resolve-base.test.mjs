// Base commit of CI (scripts/ci/resolve-base.sh) on a throwaway git repository.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const resolveBase = fileURLToPath(new URL("resolve-base.sh", import.meta.url));
const changedPaths = fileURLToPath(new URL("changed-paths.sh", import.meta.url));

function repo(fn) {
  const dir = mkdtempSync(join(tmpdir(), "resolve-base-"));
  try {
    const git = (...args) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
        cwd: dir,
        encoding: "utf8",
      }).trim();
    const commit = (file, message) => {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), `${message}\n`);
      git("add", "-A");
      git("commit", "-q", "-m", message);
      return git("rev-parse", "HEAD");
    };
    const run = (script, ...args) => execFileSync(script, args, { cwd: dir, encoding: "utf8" });
    git("init", "-q", "-b", "main");
    return fn({ git, commit, run });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("pull_request: the merge commit's first parent wins over a stale base.sha", () =>
  repo(({ git, commit, run }) => {
    const staleBase = commit("README.md", "base");
    git("checkout", "-q", "-b", "docs");
    commit("docs/scenarios/slice-0.md", "docs only");
    git("checkout", "-q", "main");
    const mainTip = commit("apps/mobile/lib/main.dart", "mobile PR merged after the event");
    // What actions/checkout gets for a pull_request: the PR head merged into the current main.
    git("merge", "-q", "--no-ff", "-m", "test merge", "docs");

    const base = run(resolveBase, staleBase, "").trim();
    assert.equal(base, mainTip);
    assert.match(run(changedPaths, base), /mobile_it=false/);
    // The old behaviour: the stale base counts the mobile PR as this one's change.
    assert.match(run(changedPaths, staleBase), /mobile_it=true/);
  }));

test("push: compares with the commit before the push", () =>
  repo(({ commit, run }) => {
    const before = commit("README.md", "before");
    commit("docs/a.md", "pushed");
    assert.equal(run(resolveBase, "", before).trim(), before);
  }));

test("push of a merge commit still uses before, not the first parent", () =>
  repo(({ git, commit, run }) => {
    const before = commit("README.md", "before");
    git("checkout", "-q", "-b", "feature");
    commit("apps/api/src/x.ts", "feature");
    git("checkout", "-q", "main");
    commit("docs/a.md", "main moved");
    git("merge", "-q", "--no-ff", "-m", "merge", "feature");
    assert.equal(run(resolveBase, "", before).trim(), before);
  }));

test("new branch (before is all zeros) or unknown base: compares with the parent", () =>
  repo(({ commit, run }) => {
    const parent = commit("README.md", "parent");
    commit("docs/a.md", "head");
    assert.equal(run(resolveBase, "", "0".repeat(40)).trim(), parent);
    assert.equal(run(resolveBase, "", "deadbeef".repeat(5)).trim(), parent);
  }));

test("pull_request without a merge commit (head checked out) uses base.sha", () =>
  repo(({ commit, run }) => {
    const base = commit("README.md", "base");
    commit("docs/a.md", "head");
    assert.equal(run(resolveBase, base, "").trim(), base);
  }));
