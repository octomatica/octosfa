#!/usr/bin/env node
// PreToolUse (Bash): before `git commit`, run lint and fast tests of the packages with staged changes.
import { spawnSync } from "node:child_process";
import { packageOf, pnpm, readInput, root, run } from "./lib.mjs";

const command = readInput().tool_input?.command ?? "";
if (!/\bgit\s+(-\S+\s+)*commit\b/.test(command)) process.exit(0);

const staged = spawnSync("git", ["diff", "--cached", "--name-only", "--diff-filter=ACMR"], {
  cwd: root,
  encoding: "utf8",
}).stdout.split("\n");

const packages = new Map();
for (const f of staged.filter(Boolean)) {
  const pkg = packageOf(f);
  if (pkg) packages.set(pkg.dir, pkg);
}

let ok = true;
for (const pkg of packages.values()) {
  if (pkg.kind === "ts") {
    ok = pnpm(["--filter", pkg.name, "lint"], root) && ok;
    ok = pnpm(["--filter", pkg.name, "test"], root) && ok;
  } else {
    const tool = pkg.kind === "flutter" ? "flutter" : "dart";
    ok = run("fvm", ["dart", "format", "--set-exit-if-changed", "."], pkg.dir) && ok;
    ok = run("fvm", [tool, "analyze"], pkg.dir) && ok;
    ok = run("fvm", [tool, "test"], pkg.dir) && ok;
  }
}
if (!ok) process.stderr.write("pre-commit hook: lint/tests failed, fix before committing\n");
process.exit(ok ? 0 : 2);
