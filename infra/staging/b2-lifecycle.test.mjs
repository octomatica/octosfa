// Task 5.9 (ADR-0074 п. 9): the lifecycle rule of `exports/` on the B2 bucket — against a fake of the
// native B2 API: dry run, apply keeping the other rules, nothing to do the second time, errors.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("b2-lifecycle.sh", import.meta.url));
const KEY_ID = "key-id-secret";
const APP_KEY = "app-key-secret";
const TOKEN = "token-secret";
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

/** A fake B2: one bucket with the given rules; records the calls. */
async function fakeB2(rules, { authStatus = 200 } = {}) {
  const state = { rules, revision: 5, calls: [] };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    state.calls.push({
      url: req.url,
      auth: req.headers.authorization,
      body: body && JSON.parse(body),
    });
    const send = (status, value) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    const base = `http://127.0.0.1:${server.address().port}`;
    if (req.url === "/b2api/v3/b2_authorize_account") {
      const expected = `Basic ${Buffer.from(`${KEY_ID}:${APP_KEY}`).toString("base64")}`;
      if (authStatus !== 200 || req.headers.authorization !== expected)
        return send(401, { status: 401, code: "bad_auth_token", message: "Invalid key" });
      return send(200, {
        accountId: "acc",
        authorizationToken: TOKEN,
        apiInfo: { storageApi: { apiUrl: base } },
      });
    }
    if (req.headers.authorization !== TOKEN) return send(401, { code: "unauthorized" });
    const sent = JSON.parse(body);
    if (req.url === "/b2api/v3/b2_list_buckets") {
      const buckets =
        sent.bucketName === "photos"
          ? [
              {
                bucketId: "b1",
                bucketName: "photos",
                lifecycleRules: state.rules,
                revision: state.revision,
              },
            ]
          : [];
      return send(200, { buckets });
    }
    if (req.url === "/b2api/v3/b2_update_bucket") {
      if (sent.ifRevisionMatches !== state.revision) return send(409, { code: "conflict" });
      state.rules = sent.lifecycleRules;
      state.revision += 1;
      return send(200, { bucketId: "b1", lifecycleRules: state.rules, revision: state.revision });
    }
    return send(404, { code: "not_found" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { state, server, url: `http://127.0.0.1:${server.address().port}` };
}

function run(args, env) {
  return new Promise((resolve) => {
    const child = spawn(script, args, { env: { PATH: process.env.PATH, ...env } });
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

const keys = (url) => ({
  B2_API_URL: url,
  B2_ADMIN_KEY_ID: KEY_ID,
  B2_ADMIN_APPLICATION_KEY: APP_KEY,
});

test("a dry run changes nothing; --apply adds the rule and keeps the others; again — nothing", async () => {
  const b2 = await fakeB2([KEEP_LAST]);
  try {
    const dry = await run(["photos"], keys(b2.url));
    assert.equal(dry.status, 0, dry.out);
    assert.match(dry.out, /dry run/);
    assert.ok(!b2.state.calls.some((c) => c.url.endsWith("b2_update_bucket")));

    const applied = await run(["photos", "--apply"], keys(b2.url));
    assert.equal(applied.status, 0, applied.out);
    assert.deepEqual(b2.state.rules, [
      { fileNamePrefix: "", daysFromHidingToDeleting: 1 },
      EXPORTS,
    ]);
    const update = b2.state.calls.find((c) => c.url.endsWith("b2_update_bucket"));
    assert.deepEqual(update.body, {
      accountId: "acc",
      bucketId: "b1",
      lifecycleRules: b2.state.rules,
      ifRevisionMatches: 5,
    });

    const again = await run(["photos", "--apply"], keys(b2.url));
    assert.equal(again.status, 0, again.out);
    assert.match(again.out, /already set/);
    assert.equal(b2.state.calls.filter((c) => c.url.endsWith("b2_update_bucket")).length, 1);
    for (const r of [dry, applied, again]) assert.doesNotMatch(r.out, /secret/);
  } finally {
    b2.server.close();
  }
});

test("an older exports/ rule is replaced", async () => {
  const b2 = await fakeB2([{ fileNamePrefix: "exports/", daysFromUploadingToHiding: 30 }]);
  try {
    const r = await run(["photos", "--apply"], keys(b2.url));
    assert.equal(r.status, 0, r.out);
    assert.deepEqual(b2.state.rules, [EXPORTS]);
  } finally {
    b2.server.close();
  }
});

test("a wrong key and an unknown bucket fail without printing secrets", async () => {
  const b2 = await fakeB2([], { authStatus: 401 });
  try {
    const bad = await run(["photos"], keys(b2.url));
    assert.equal(bad.status, 1);
    assert.match(bad.out, /b2_authorize_account: HTTP 401 bad_auth_token: Invalid key/);
    assert.doesNotMatch(bad.out, /secret/);
  } finally {
    b2.server.close();
  }
  const ok = await fakeB2([]);
  try {
    const missing = await run(["nope", "--apply"], keys(ok.url));
    assert.equal(missing.status, 1);
    assert.match(missing.out, /no such bucket: nope/);
  } finally {
    ok.server.close();
  }
});

test("usage and missing keys", async () => {
  assert.equal((await run([], {})).status, 2);
  assert.equal((await run(["a", "b"], {})).status, 2);
  assert.equal((await run(["a", "--force"], {})).status, 2);
  const r = await run(["photos"], { B2_ADMIN_KEY_ID: "x" });
  assert.equal(r.status, 1);
  assert.match(r.out, /B2_ADMIN_APPLICATION_KEY is not set/);
  const net = await run(["photos"], {
    ...keys("http://127.0.0.1:9"),
    B2_API_URL: "http://127.0.0.1:9",
  });
  assert.equal(net.status, 1);
  assert.match(net.out, /b2_authorize_account: no network/);
});
