// Task 0.12: the Firebase app config of apps/mobile is written from secrets, never logged.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("firebase-config.sh", import.meta.url));
const b64 = (text) => Buffer.from(text).toString("base64");
const android = JSON.stringify({ client: [{ api_key: [{ current_key: "AIza-secret" }] }] });

/** Runs the script in a temporary repository root with the given secrets. */
function run(args, env) {
  const root = mkdtempSync(join(tmpdir(), "sfa-firebase-config-"));
  for (const dir of ["android/app", "ios/Runner", "lib"]) {
    mkdirSync(join(root, "apps", "mobile", dir), { recursive: true });
  }
  const result = spawnSync(script, args, {
    cwd: root,
    encoding: "utf8",
    env: { PATH: process.env.PATH, ...env },
  });
  const read = (path) => {
    const file = join(root, "apps", "mobile", path);
    return existsSync(file) ? readFileSync(file, "utf8") : null;
  };
  return { ...result, read, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

test("writes each requested platform and does not log the contents", () => {
  const r = run(["android", "ios", "dart"], {
    FIREBASE_GOOGLE_SERVICES_JSON: b64(android),
    FIREBASE_GOOGLE_SERVICE_INFO_PLIST: b64("<plist>ios-secret</plist>"),
    FIREBASE_OPTIONS_DART: b64("class DefaultFirebaseOptions {}"),
  });
  try {
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.read("android/app/google-services.json"), android);
    assert.equal(r.read("ios/Runner/GoogleService-Info.plist"), "<plist>ios-secret</plist>");
    assert.equal(r.read("lib/firebase_options.dart"), "class DefaultFirebaseOptions {}");
    assert.doesNotMatch(r.stdout + r.stderr, /secret/);
  } finally {
    r.cleanup();
  }
});

test("writes only the requested platforms", () => {
  const r = run(["android"], { FIREBASE_GOOGLE_SERVICES_JSON: b64(android) });
  try {
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.read("ios/Runner/GoogleService-Info.plist"), null);
  } finally {
    r.cleanup();
  }
});

test("a missing secret fails with its name", () => {
  const r = run(["android"], {});
  try {
    assert.equal(r.status, 1);
    assert.match(r.stdout, /::error::secret FIREBASE_GOOGLE_SERVICES_JSON is not set/);
  } finally {
    r.cleanup();
  }
});

test("a secret that is not a google-services.json fails and leaves no file", () => {
  const r = run(["android"], { FIREBASE_GOOGLE_SERVICES_JSON: b64("not json") });
  try {
    assert.equal(r.status, 1);
    assert.equal(r.read("android/app/google-services.json"), null);
  } finally {
    r.cleanup();
  }
});

test("an unknown platform is a usage error", () => {
  const r = run(["web"], {});
  try {
    assert.equal(r.status, 2);
  } finally {
    r.cleanup();
  }
});
