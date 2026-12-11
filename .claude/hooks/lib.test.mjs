import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  dartTestArgs,
  embedHost,
  embedHostDefines,
  packageOf,
  prepareDart,
  root,
  run,
} from "./lib.mjs";

test("missing tool is a warning, not a failure", () => {
  assert.equal(run("definitely-not-a-real-binary-xyz", ["--version"]), true);
});

test("failing command is a failure", () => {
  assert.equal(run(process.execPath, ["-e", "process.exit(3)"]), false);
});

test("the embed host is found by its path and tested as CI does (ADR-0145 p. 7)", () => {
  const pkg = packageOf(`${embedHost}/test/embedded_resources_test.dart`);
  assert.equal(pkg?.name, embedHost);
  assert.equal(pkg?.kind, "flutter");
  assert.deepEqual(dartTestArgs(pkg), embedHostDefines);
  const ci = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.ok(ci.includes(`test ${embedHostDefines.join(" ")}`), "ci.yml runs the same defines");
});

test("other Dart packages: no defines, nothing to prepare", () => {
  const pkg = packageOf("apps/mobile/packages/sfa_config/lib/sfa_config.dart");
  assert.equal(pkg?.name, "apps/mobile/packages/sfa_config");
  assert.deepEqual(dartTestArgs(pkg), []);
  assert.equal(prepareDart(pkg), true);
});
