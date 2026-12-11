#!/usr/bin/env node
// PostToolUse (Edit|Write|MultiEdit): format the edited file, then check types in its package.
import { packageOf, pnpm, prepareDart, readInput, root, run } from "./lib.mjs";

const file = readInput().tool_input?.file_path;
if (!file) process.exit(0);

const pkg = packageOf(file);
if (!pkg) process.exit(0);

let ok = true;
if (pkg.kind === "ts") {
  if (/\.(ts|tsx|js|mjs|cjs|json|jsonc)$/.test(file)) {
    pnpm(["exec", "biome", "format", "--write", "--no-errors-on-unmatched", file], root);
    ok = pnpm(["--filter", pkg.name, "typecheck"], root);
  }
} else {
  const dart = pkg.kind === "flutter" ? ["fvm", "flutter"] : ["fvm", "dart"];
  if (file.endsWith(".dart")) {
    run("fvm", ["dart", "format", file], pkg.dir);
    ok = prepareDart(pkg) && run(dart[0], [dart[1], "analyze"], pkg.dir);
  }
}
process.exit(ok ? 0 : 2);
