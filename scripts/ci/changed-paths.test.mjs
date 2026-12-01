// Path filters of CI (scripts/ci/changed-paths.sh) on a throwaway git repository.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("changed-paths.sh", import.meta.url));

// Commits `files` on top of a base commit holding `baseFiles` and returns the parsed outputs of the
// script. `remove` lists base files the change deletes (with an added file: a rename).
function filters(files, { baseFiles = [], remove = [] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "changed-paths-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" });
    const write = (file) => {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(join(dir, file), "same content\n");
    };
    git("init", "-q");
    for (const file of baseFiles) write(file);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
    const base = git("rev-parse", "HEAD").trim();
    for (const file of remove) rmSync(join(dir, file));
    for (const file of files) {
      write(file);
    }
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "change");
    const out = execFileSync(script, [base], { cwd: dir, encoding: "utf8" });
    return Object.fromEntries(
      out
        .trim()
        .split("\n")
        .map((line) => line.split("=")),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const none = {
  ts: "false",
  dart: "false",
  db: "false",
  e2e: "false",
  mobile_it: "false",
  mobile_flows: "false",
  mobile_release: "false",
  staging: "false",
  help: "false",
  loadtest: "false",
};

test("markdown only (CLAUDE.md of a package, docs) triggers no job", () => {
  assert.deepEqual(
    filters(["apps/api/CLAUDE.md", "docs/rfc/0001-offline-sync.md", "README.md"]),
    none,
  );
});

test("the load-test stand triggers ts: the API and worker tests run its history.sql", () => {
  assert.deepEqual(filters(["infra/loadtest/history.sql"]), {
    ...none,
    ts: "true",
    loadtest: "true",
  });
});

test("an article of the admin help triggers ts, e2e and staging: it is in the admin and the API", () => {
  assert.deepEqual(filters(["docs/help/project-admin/outlets.md"]), {
    ...none,
    ts: "true",
    e2e: "true",
    staging: "true",
    help: "true",
  });
});

test("@sfa/help is in the API image and the admin: it triggers the jobs that run them", () => {
  assert.deepEqual(filters(["packages/help/src/article.ts"]), {
    ...none,
    ts: "true",
    e2e: "true",
    mobile_it: "true",
    staging: "true",
  });
});

test("API code triggers the jobs that run against the API", () => {
  assert.deepEqual(filters(["apps/api/src/main.ts", "apps/api/CLAUDE.md"]), {
    ...none,
    ts: "true",
    e2e: "true",
    mobile_it: "true",
    staging: "true",
  });
});

test("@sfa/config is in the API image: it triggers the jobs that run the image", () => {
  assert.deepEqual(filters(["packages/config/src/publish.ts"]), {
    ...none,
    ts: "true",
    e2e: "true",
    mobile_it: "true",
    staging: "true",
  });
});

test("worker code is in the API image: ts, the admin e2e (it runs the worker) and staging", () => {
  assert.deepEqual(filters(["apps/worker/src/main.ts"]), {
    ...none,
    ts: "true",
    e2e: "true",
    staging: "true",
  });
});

test("mobile code triggers dart, mobile-it and the flows only", () => {
  assert.deepEqual(filters(["apps/mobile/lib/main.dart"]), {
    ...none,
    dart: "true",
    mobile_it: "true",
    mobile_flows: "true",
  });
});

test("the deploy scripts of staging and production and their workflows trigger the staging job", () => {
  for (const file of [
    "infra/staging/deploy.sh",
    "infra/staging/nginx/octosfa.conf",
    "infra/production/backup.sh",
    ".github/workflows/deploy-staging.yml",
    ".github/workflows/deploy-production.yml",
    ".github/workflows/deploy-server.yml",
  ]) {
    assert.equal(filters([file]).staging, "true", file);
  }
  assert.equal(filters(["infra/production/README.md"]).staging, "false");
});

test("a Maestro flow triggers the flows", () => {
  assert.equal(filters(["apps/mobile/maestro/s1-7.yaml"]).mobile_flows, "true");
});

test("the release path triggers its check: workflows, release script, Android build and signing", () => {
  for (const file of [
    ".github/workflows/ci.yml",
    ".github/workflows/deploy-staging.yml",
    ".github/actionlint.yaml",
    "scripts/release/mobile-release.mjs",
    "apps/mobile/tool/staging.sh",
    "apps/mobile/tool/release.sh",
    "apps/mobile/pubspec.yaml",
    "apps/mobile/CHANGELOG.md",
  ]) {
    assert.equal(filters([file]).mobile_release, "true", file);
  }
  // No release APK in CI (ADR-0095): the Android project, fastlane and the app's code do not run it.
  for (const file of [
    "apps/mobile/lib/main.dart",
    "apps/mobile/android/app/build.gradle.kts",
    "apps/mobile/fastlane/Fastfile",
    "apps/mobile/pubspec.lock",
    "apps/mobile/README.md",
  ]) {
    assert.equal(filters([file]).mobile_release, "false", file);
  }
  // A CHANGELOG line alone runs the CHANGELOG check, not the app's tests.
  assert.deepEqual(
    [filters(["apps/mobile/CHANGELOG.md"]).dart, filters(["apps/mobile/CHANGELOG.md"]).mobile_it],
    ["false", "false"],
  );
});

test("the demo set triggers the API tests and the shared fixtures in dart", () => {
  assert.deepEqual(filters(["demo/outlets.csv"]), { ...none, ts: "true", dart: "true" });
});

test("agent prompts (.claude/agents/*.md) trigger no job", () => {
  assert.deepEqual(filters([".claude/agents/reviewer.md"]), none);
});

test("code renamed to .md still triggers its jobs", () => {
  const out = filters(["apps/api/src/x.md"], {
    baseFiles: ["apps/api/src/x.ts"],
    remove: ["apps/api/src/x.ts"],
  });
  assert.equal(out.ts, "true");
  assert.equal(out.mobile_it, "true");
});

test("unknown base fails instead of reporting no changes", () => {
  const run = spawnSync(script, ["deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"], { encoding: "utf8" });
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /=false/);
});
