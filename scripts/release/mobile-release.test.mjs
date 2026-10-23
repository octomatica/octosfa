// Release of the mobile app without stores (task 7.9): tag, pubspec and CHANGELOG agree.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  check,
  compareVersions,
  lint,
  parseChangelog,
  previousTag,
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
