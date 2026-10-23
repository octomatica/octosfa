// Release of the mobile app without stores (task 7.9): tag, pubspec and CHANGELOG agree.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  changelogReminder,
  check,
  compareVersions,
  lint,
  parseChangelog,
  previousTag,
  publishRelease,
  pubspecVersion,
  releaseNotes,
  tagVersion,
} from "./mobile-release.mjs";

const script = fileURLToPath(new URL("mobile-release.mjs", import.meta.url));

const changelog = `# Changelog

Intro.

## [Unreleased]

## [1.1.0] - 2026-11-02

### Added

- Update available strip.

## [1.0.0] - 2026-10-23

### Added

- First release.
`;
const pubspec = (version) => `name: sfa\nversion: ${version}\n`;

test("reads the version and the build number of pubspec.yaml", () => {
  assert.deepEqual(pubspecVersion(pubspec("1.4.0+27")), { version: "1.4.0", build: 27 });
  assert.throws(() => pubspecVersion(pubspec("1.4.0")), /X\.Y\.Z\+N/);
});

test("only mobile/vX.Y.Z is a release tag", () => {
  assert.equal(tagVersion("mobile/v1.4.0"), "1.4.0");
  for (const tag of ["v1.4.0", "mobile/v1.4", "mobile/v1.4.0+3", "server/v2026.10.23"]) {
    assert.throws(() => tagVersion(tag), /mobile\/vX\.Y\.Z/, tag);
  }
});

test("compares versions by number, not as text", () => {
  assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
  assert.equal(compareVersions("1.0.0", "1.0.0"), 0);
  assert.equal(compareVersions("0.9.9", "1.0.0"), -1);
});

test("parses the sections, newest first", () => {
  const sections = parseChangelog(changelog);
  assert.deepEqual(
    sections.map((s) => [s.name, s.date]),
    [
      ["Unreleased", null],
      ["1.1.0", "2026-11-02"],
      ["1.0.0", "2026-10-23"],
    ],
  );
  assert.equal(sections[0].body, "");
  assert.equal(sections[2].body, "### Added\n\n- First release.");
});

test("rejects a malformed CHANGELOG", () => {
  const cases = [
    ["Changelog\n\n## [Unreleased]\n", /must start/],
    ["# Changelog\n\n## [1.0.0] - 2026-10-23\n\n- a\n", /Unreleased/],
    ["# Changelog\n\n## [Unreleased]\n\n## 1.0.0\n", /is not/],
    ["# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 23.10.2026\n", /is not/],
    [
      "# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-10-23\n\n- a\n\n## [1.1.0] - 2026-11-02\n\n- b\n",
      /newest first/,
    ],
    [
      "# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-10-23\n\n- a\n\n## [1.0.0] - 2026-10-22\n\n- b\n",
      /newest first/,
    ],
    ["# Changelog\n\n## [Unreleased]\n\n## [1.0.0] - 2026-10-23\n\n", /empty/],
  ];
  for (const [text, error] of cases) assert.throws(() => parseChangelog(text), error, text);
});

test("the notes of a version are its section", () => {
  assert.equal(releaseNotes(changelog, "1.1.0"), "### Added\n\n- Update available strip.");
  assert.throws(() => releaseNotes(changelog, "1.2.0"), /no section/);
});

test("a tag needs the same version in pubspec and its CHANGELOG section", () => {
  assert.deepEqual(check("mobile/v1.1.0", changelog, pubspec("1.1.0+12")), {
    version: "1.1.0",
    build: 12,
  });
  assert.throws(
    () => check("mobile/v1.1.0", changelog, pubspec("1.0.0+11")),
    /pubspec\.yaml has 1\.0\.0\+11/,
  );
  assert.throws(() => check("mobile/v1.2.0", changelog, pubspec("1.2.0+13")), /no section/);
});

test("between releases pubspec has the latest released version", () => {
  lint(changelog, pubspec("1.1.0+14"));
  assert.throws(() => lint(changelog, pubspec("1.2.0+14")), /a release PR changes both/);
  // Before the first release there is nothing to compare with.
  lint("# Changelog\n\n## [Unreleased]\n\n- Everything.\n", pubspec("1.0.0+1"));
});

test("the previous release tag is the newest older mobile tag", () => {
  const tags = [
    "mobile/v1.0.0",
    "mobile/v1.10.0",
    "mobile/v1.9.0",
    "server/v2026.10.23",
    "mobile/vbad",
  ];
  assert.equal(previousTag(tags, "1.10.0"), "mobile/v1.9.0");
  assert.equal(previousTag(tags, "1.9.1"), "mobile/v1.9.0");
  assert.equal(previousTag(tags, "1.0.0"), null);
});

test("the command line prints GITHUB_OUTPUT lines and fails with a message", () => {
  const root = mkdtempSync(join(tmpdir(), "sfa-mobile-release-"));
  try {
    mkdirSync(join(root, "apps", "mobile"), { recursive: true });
    writeFileSync(join(root, "apps", "mobile", "CHANGELOG.md"), changelog);
    writeFileSync(join(root, "apps", "mobile", "pubspec.yaml"), pubspec("1.1.0+12"));
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "base");
    git("tag", "mobile/v1.0.0");
    const run = (...args) =>
      spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });

    const ok = run("check", "mobile/v1.1.0");
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(ok.stdout, "version=1.1.0\nbuild=12\nprevious_tag=mobile/v1.0.0\n");

    assert.equal(run("notes", "1.0.0").stdout, "### Added\n\n- First release.\n");
    assert.equal(run("lint").status, 0);

    const bad = run("check", "mobile/v1.2.0");
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /^error: tag mobile\/v1\.2\.0 but/);
    assert.equal(run("unknown").status, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the CHANGELOG of the app passes its own lint", () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  lint(
    readFileSync(join(repo, "apps/mobile/CHANGELOG.md"), "utf8"),
    readFileSync(join(repo, "apps/mobile/pubspec.yaml"), "utf8"),
  );
});

/** A fake admin API: records the calls, answers login, app-releases and logout. */
function fakeApi({ login = 200, admin = true, create = 201 } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, ...init, body: init.body ? JSON.parse(init.body) : undefined });
    const reply = (status, body = {}, headers = {}) => ({
      ok: status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
      headers: new Headers(headers),
    });
    if (url.endsWith("/auth/login")) {
      return reply(
        login,
        { access_token: "access-1", user: { is_platform_admin: admin } },
        { "set-cookie": "sfa_admin_refresh=r-1; Path=/; HttpOnly" },
      );
    }
    if (url.endsWith("/app-releases")) return reply(create, { error: "x" });
    return reply(204);
  };
  return { calls, fetchImpl };
}
const release = {
  apiUrl: "https://api.example/",
  email: "admin@example.com",
  password: "secret",
  version: "1.1.0",
  build: 12,
  notes: "- Update available strip.",
  today: "2026-10-23",
};

test("publish adds the release as a Platform admin and signs out", async () => {
  const api = fakeApi();
  assert.equal(await publishRelease(release, api.fetchImpl), "created");
  assert.deepEqual(
    api.calls.map((c) => c.url),
    [
      "https://api.example/api/admin/v1/auth/login",
      "https://api.example/api/admin/v1/app-releases",
      "https://api.example/api/admin/v1/auth/logout",
    ],
  );
  assert.deepEqual(api.calls[0].body, { email: "admin@example.com", password: "secret" });
  assert.equal(api.calls[1].headers.authorization, "Bearer access-1");
  assert.deepEqual(api.calls[1].body, {
    version: "1.1.0",
    build: 12,
    platforms: ["android", "ios"],
    status: "released",
    released_at: "2026-10-23",
    notes: "- Update available strip.",
  });
  assert.equal(api.calls[2].headers.cookie, "sfa_admin_refresh=r-1");
});

test("publish leaves a version already in App versions as it is", async () => {
  const api = fakeApi({ create: 409 });
  assert.equal(await publishRelease(release, api.fetchImpl), "exists");
  assert.equal(api.calls.at(-1).url.endsWith("/auth/logout"), true);
});

test("publish fails on a wrong sign-in, a non-Platform admin or an API error", async () => {
  await assert.rejects(publishRelease(release, fakeApi({ login: 401 }).fetchImpl), /HTTP 401/);
  const notAdmin = fakeApi({ admin: false });
  await assert.rejects(publishRelease(release, notAdmin.fetchImpl), /not a Platform admin/);
  assert.equal(
    notAdmin.calls.some((c) => c.url.endsWith("/app-releases")),
    false,
  );
  assert.equal(notAdmin.calls.at(-1).url.endsWith("/auth/logout"), true);
  await assert.rejects(publishRelease(release, fakeApi({ create: 400 }).fetchImpl), /HTTP 400/);
});

test("publish on the command line needs the admin's email and password", () => {
  const repo = fileURLToPath(new URL("../..", import.meta.url));
  const r = spawnSync(process.execPath, [script, "publish"], {
    cwd: repo,
    encoding: "utf8",
    env: { PATH: process.env.PATH },
  });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /SFA_ADMIN_EMAIL is not set/);
});

test("reminder: app code changed without a CHANGELOG line", () => {
  const message = changelogReminder([
    "apps/mobile/lib/features/visit/visit_page.dart",
    "apps/api/src/x.ts",
  ]);
  assert.match(message, /1 file\(s\) of apps\/mobile\/lib\/ changed/);
  assert.match(message, /## \[Unreleased\]/);
});

test("reminder: none with a CHANGELOG line, outside lib/ or for generated code", () => {
  assert.equal(changelogReminder(["apps/mobile/lib/main.dart", "apps/mobile/CHANGELOG.md"]), null);
  assert.equal(changelogReminder(["apps/mobile/test/a_test.dart", "apps/admin/src/a.tsx"]), null);
  assert.equal(
    changelogReminder([
      "apps/mobile/lib/api/generated/models/sync_outlet.dart",
      "apps/mobile/lib/data/db.g.dart",
    ]),
    null,
  );
});

test("reminder CLI warns as a GitHub annotation and never fails", () => {
  const root = mkdtempSync(join(tmpdir(), "mobile-reminder-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
    git("init", "-q");
    git("config", "user.email", "ci@example.com");
    git("config", "user.name", "CI");
    mkdirSync(join(root, "apps/mobile/lib"), { recursive: true });
    writeFileSync(join(root, "apps/mobile/CHANGELOG.md"), changelog);
    writeFileSync(join(root, "apps/mobile/pubspec.yaml"), "version: 1.1.0+5\n");
    git("add", "-A");
    git("commit", "-qm", "base");
    const base = git("rev-parse", "HEAD").trim();
    writeFileSync(join(root, "apps/mobile/lib/main.dart"), "void main() {}\n");
    git("add", "-A");
    git("commit", "-qm", "code");
    const r = spawnSync(process.execPath, [script, "reminder", base], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_ACTIONS: "true" },
    });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^::warning file=apps\/mobile\/CHANGELOG\.md,title=CHANGELOG::1 file/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
