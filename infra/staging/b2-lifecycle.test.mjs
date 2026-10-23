// Task 5.9 (ADR-0076 п. 9): the lifecycle rule of `exports/` on the B2 bucket — against a fake
// `b2` CLI on PATH: dry run, apply keeping the other rules, nothing to do the second time, errors.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("b2-lifecycle.sh", import.meta.url));
const KEEP_LAST = {
  fileNamePrefix: "",
  daysFromUploadingToHiding: null,
  daysFromHidingToDeleting: 1,
};
const EXPORTS = {
  fileNamePrefix: "exports/",
  daysFromUploadingToHiding: 7,
  daysFromHidingToDeleting: 1,
};

// The fake CLI: `b2 bucket get <name>` prints the bucket of state.json, `b2 bucket update
// --lifecycle-rule … <name>` replaces its rules; every call is logged. With `bumpOnGet` set,
// each get after the first raises the revision, as a concurrent change would.
const FAKE = `#!/usr/bin/env node
const fs = require("node:fs");
const path = require("node:path");
const file = path.join(__dirname, "state.json");
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const args = process.argv.slice(2);
state.calls.push(args);
const save = () => fs.writeFileSync(file, JSON.stringify(state));
const name = args[args.length - 1];
if (state.authError) {
  save();
  console.error("ERROR: unauthorized");
  process.exit(1);
}
if (name !== "photos") {
  save();
  console.error("ERROR: Bucket not found: " + name);
  process.exit(1);
}
const bucket = () => ({ bucketId: "b1", bucketName: "photos", bucketType: "allPrivate", lifecycleRules: state.rules, revision: state.revision });
if (args[0] === "bucket" && args[1] === "get") {
  state.gets += 1;
  if (state.bumpOnGet && state.gets > 1) state.revision += 1;
  save();
  console.log(JSON.stringify(bucket(), null, 2));
} else if (args[0] === "bucket" && args[1] === "update") {
  const rules = [];
  for (let i = 2; i < args.length - 1; i += 2) {
    if (args[i] !== "--lifecycle-rule") process.exit(3);
    rules.push(JSON.parse(args[i + 1]));
  }
  state.rules = rules;
  state.revision += 1;
  save();
  console.log(JSON.stringify(bucket(), null, 2));
} else {
  save();
  process.exit(3);
}
`;

async function fakeB2(rules, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), "fake-b2-"));
  await writeFile(join(dir, "b2"), FAKE);
  await chmod(join(dir, "b2"), 0o755);
  const stateFile = join(dir, "state.json");
  await writeFile(
    stateFile,
    JSON.stringify({ rules, revision: 5, gets: 0, calls: [], ...options }),
  );
  return {
    dir,
    state: async () => JSON.parse(await readFile(stateFile, "utf8")),
    close: () => rm(dir, { recursive: true, force: true }),
  };
}

function run(args, path) {
  return new Promise((resolve) => {
    const child = spawn(script, args, { env: { PATH: path } });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      out += d;
    });
    child.on("close", (status) => resolve({ status, out }));
  });
}

const withFake = (b2) => `${b2.dir}:${process.env.PATH}`;
const updates = (state) => state.calls.filter((c) => c[1] === "update");

test("a dry run changes nothing; --apply adds the rule and keeps the others; again — nothing", async () => {
  const b2 = await fakeB2([KEEP_LAST]);
  try {
    const dry = await run(["photos"], withFake(b2));
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /dry run/);
    assert.equal(updates(await b2.state()).length, 0);

    const applied = await run(["photos", "--apply"], withFake(b2));
    assert.equal(applied.status, 0, applied.out);
    const state = await b2.state();
    assert.deepEqual(state.rules, [{ fileNamePrefix: "", daysFromHidingToDeleting: 1 }, EXPORTS]);
    // Only the rules: the bucket type and other settings are left to the CLI's defaults (unchanged).
    assert.deepEqual(updates(state), [
      [
        "bucket",
        "update",
        "--lifecycle-rule",
        JSON.stringify({ fileNamePrefix: "", daysFromHidingToDeleting: 1 }),
        "--lifecycle-rule",
        JSON.stringify(EXPORTS),
        "photos",
      ],
    ]);
    assert.match(applied.out, /updated, rules now: .*exports\//);

    const again = await run(["photos", "--apply"], withFake(b2));
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /already set/);
    assert.equal(updates(await b2.state()).length, 1);
  } finally {
    await b2.close();
  }
});

test("an older exports/ rule is replaced", async () => {
  const b2 = await fakeB2([{ fileNamePrefix: "exports/", daysFromUploadingToHiding: 30 }]);
  try {
    const r = await run(["photos", "--apply"], withFake(b2));
    assert.equal(r.status, 0, r.out);
    assert.deepEqual((await b2.state()).rules, [EXPORTS]);
  } finally {
    await b2.close();
  }
});

test("a bucket changed between the reads is not overwritten", async () => {
  const b2 = await fakeB2([KEEP_LAST], { bumpOnGet: true });
  try {
    const r = await run(["photos", "--apply"], withFake(b2));
    assert.equal(r.status, 1);
    assert.match(r.out, /changed while the script ran/);
    assert.equal(updates(await b2.state()).length, 0);
  } finally {
    await b2.close();
  }
});

test("a key the CLI refuses and an unknown bucket fail with the CLI's error", async () => {
  const bad = await fakeB2([], { authError: true });
  try {
    const r = await run(["photos"], withFake(bad));
    assert.equal(r.status, 1);
    assert.match(r.out, /ERROR: unauthorized/);
    assert.match(r.out, /b2 bucket get photos failed: check the key/);
  } finally {
    await bad.close();
  }
  const ok = await fakeB2([]);
  try {
    const missing = await run(["nope", "--apply"], withFake(ok));
    assert.equal(missing.status, 1);
    assert.match(missing.out, /Bucket not found: nope/);
    assert.equal(updates(await ok.state()).length, 0);
  } finally {
    await ok.close();
  }
});

test("usage and a missing CLI", async () => {
  const path = process.env.PATH;
  assert.equal((await run([], path)).status, 2);
  assert.equal((await run(["a", "b"], path)).status, 2);
  assert.equal((await run(["a", "--force"], path)).status, 2);
  const dir = await mkdtemp(join(tmpdir(), "no-b2-"));
  try {
    // Only bash and jq on PATH, no b2.
    const r = await run(["photos"], `${dir}:/usr/bin:/bin`);
    assert.equal(r.status, 1);
    assert.match(r.out, /b2 is required/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
