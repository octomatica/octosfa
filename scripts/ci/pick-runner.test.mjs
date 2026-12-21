// Where jobs go: the owner's machine when it is online, GitHub's runner otherwise (pick-runner.sh).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("pick-runner.sh", import.meta.url));
const ci = '["self-hosted","Linux","X64","octosfa-ci"]';
const mobile = '["self-hosted","octosfa-mobile"]';
const runner = (status, ...labels) => ({ status, labels: labels.map((name) => ({ name })) });
const list = (...runners) => JSON.stringify({ total_count: runners.length, runners });

function run(args, env) {
  const r = spawnSync(script, args, {
    encoding: "utf8",
    env: { PATH: process.env.PATH, GITHUB_REPOSITORY: "o/r", ...env },
  });
  return {
    ...r,
    out: Object.fromEntries(
      r.stdout
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split(/=(.*)/s, 2)),
    ),
  };
}

test("an empty variable means GitHub's runner", () => {
  const r = run(["ts=", "dart="], {});
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.out, { ts: '"ubuntu-latest"', dart: '"ubuntu-latest"' });
});

test("without a token the labels are used as given", () => {
  const r = run([`ts=${ci}`, `mobile_it=${mobile}`], {});
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.out, { ts: ci, mobile_it: mobile });
});

test("an online runner with all the labels keeps the job on the machine", () => {
  const runners = list(
    runner("online", "self-hosted", "Linux", "X64", "octosfa-mobile"),
    runner("online", "self-hosted", "linux", "x64", "octosfa-ci"),
  );
  const r = run([`ts=${ci}`, `mobile_it=${mobile}`], { RUNNERS_JSON: runners });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.out, { ts: ci, mobile_it: mobile });
});

test("an offline machine or missing label sends the job to GitHub with a warning", () => {
  const runners = list(
    runner("offline", "self-hosted", "Linux", "X64", "octosfa-ci"),
    runner("online", "self-hosted", "Linux", "X64", "octosfa-mobile"),
  );
  const r = run([`ts=${ci}`, `mobile_it=${mobile}`], { RUNNERS_JSON: runners });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.out, { ts: '"ubuntu-latest"', mobile_it: mobile });
  assert.match(r.stderr, /::warning::ts: no online runner/);
});

test("a token that cannot read the runners falls back to GitHub's runner", () => {
  const bin = mkdtempSync(join(tmpdir(), "pick-runner-"));
  try {
    writeFileSync(join(bin, "gh"), "#!/bin/sh\necho 'HTTP 403' >&2\nexit 1\n");
    chmodSync(join(bin, "gh"), 0o755);
    const r = run([`ts=${ci}`], { GH_TOKEN: "t", PATH: `${bin}:${process.env.PATH}` });
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.out, { ts: '"ubuntu-latest"' });
    assert.match(r.stderr, /cannot read self-hosted runners/);
  } finally {
    rmSync(bin, { recursive: true, force: true });
  }
});

test("labels that are not a JSON array of strings fail the step", () => {
  const r = run(["ts=self-hosted"], {});
  assert.equal(r.status, 1);
  assert.match(r.stderr, /must be a JSON array of strings/);
});

test("a pull request from another repository never goes to the owner's machine", () => {
  const runners = list(runner("online", "self-hosted", "Linux", "X64", "octosfa-ci"));
  for (const env of [{ FOREIGN: "true" }, { FOREIGN: "true", RUNNERS_JSON: runners }]) {
    const r = run([`ts=${ci}`, "dart=", `mobile_it=${mobile}`], env);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(r.out, {
      ts: '"ubuntu-latest"',
      dart: '"ubuntu-latest"',
      mobile_it: '"ubuntu-latest"',
    });
    assert.match(r.stderr, /another repository/);
  }
});

test("FOREIGN=false keeps the usual choice", () => {
  const r = run([`ts=${ci}`], { FOREIGN: "false" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.out, { ts: ci });
});
