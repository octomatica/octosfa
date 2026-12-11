#!/usr/bin/env node
// PreToolUse (Bash): before `git commit`, run lint and fast tests of the packages being committed.
// The hook fires before the whole command runs, so for `git add ... && git commit`, `commit -a`
// and `commit <paths>` the file list is derived from the command, not only from the index.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { analyzeCommand } from "./command-parse.mjs";
import { dartTestArgs, packageOf, pnpm, prepareDart, readInput, root, run } from "./lib.mjs";

const command = readInput().tool_input?.command ?? "";
const info = analyzeCommand(command);
if (!info.isCommit) process.exit(0);

const gitLines = (...args) =>
  spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean);

let files;
if (info.paths.length > 0 && !info.all) {
  // `git commit <paths>` commits exactly those paths; a directory stands for what is inside it.
  files = info.paths.map((p) =>
    existsSync(join(root, p)) && statSync(join(root, p)).isDirectory() ? join(p, "_") : p,
  );
} else {
  files = gitLines("diff", "--cached", "--name-only", "--diff-filter=ACMR");
  if (info.all || info.stagesFiles)
    files.push(...gitLines("diff", "--name-only", "--diff-filter=ACMR"));
  if (info.stagesFiles) files.push(...gitLines("ls-files", "--others", "--exclude-standard"));
}

const packages = new Map();
for (const f of files) {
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
    if (!prepareDart(pkg)) {
      ok = false;
      continue;
    }
    ok = run("fvm", [tool, "analyze"], pkg.dir) && ok;
    ok = run("fvm", [tool, "test", ...dartTestArgs(pkg)], pkg.dir) && ok;
  }
}
if (!ok) process.stderr.write("pre-commit hook: lint/tests failed, fix before committing\n");
process.exit(ok ? 0 : 2);
