import assert from "node:assert/strict";
import { test } from "node:test";
import { run } from "./lib.mjs";

test("missing tool is a warning, not a failure", () => {
  assert.equal(run("definitely-not-a-real-binary-xyz", ["--version"]), true);
});

test("failing command is a failure", () => {
  assert.equal(run(process.execPath, ["-e", "process.exit(3)"]), false);
});
