// Callers of the shared deploy job (ADR-0144, ADR-0146): without `secrets: inherit` the called
// workflow gets an empty `secrets` context, Environment secrets included, and every deploy stops on
// the name check.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const workflows = new URL("../../.github/workflows/", import.meta.url);

for (const caller of ["deploy-staging.yml", "deploy-production.yml"]) {
  test(`${caller} passes the secrets to deploy-server.yml`, () => {
    const text = readFileSync(new URL(caller, workflows), "utf8");
    const job = text.match(
      /^ {4}uses: \.\/\.github\/workflows\/deploy-server\.yml\n((?: {4}\S.*\n| {6}.*\n)*)/m,
    );
    assert.ok(job, `${caller} does not call deploy-server.yml`);
    assert.match(job[1], /^ {4}secrets: inherit$/m);
  });
}
