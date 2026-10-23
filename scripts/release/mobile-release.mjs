#!/usr/bin/env node
// Release of the mobile app without stores (task 7.9, ADR-0069, ADR-0090): the tag
// `mobile/vX.Y.Z`, the version in apps/mobile/pubspec.yaml and the section of apps/mobile/CHANGELOG.md
// must agree before anything is built or sent to testers.
//
// Usage (from the repository root):
//   node scripts/release/mobile-release.mjs check <tag>   tag = pubspec version, CHANGELOG has its section;
//                                                         prints version=, build=, previous_tag= (GITHUB_OUTPUT)
//   node scripts/release/mobile-release.mjs notes <X.Y.Z> prints the CHANGELOG section of the version
//   node scripts/release/mobile-release.mjs lint          CHANGELOG format; pubspec version is the latest section
//   node scripts/release/mobile-release.mjs publish       the release in App versions of the admin (ADR-0095):
//                                                         SFA_ADMIN_EMAIL, SFA_ADMIN_PASSWORD of a Platform admin,
//                                                         SFA_ADMIN_API_URL (default: staging)
//   node scripts/release/mobile-release.mjs reminder <base> warns (never fails) when the app's code changed since
//                                                         <base> but CHANGELOG.md did not (CI job `changes`)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

/** `version: X.Y.Z+N` of pubspec.yaml as { version, build }. */
export function pubspecVersion(pubspec) {
  const m = /^version:\s*(\d+\.\d+\.\d+)\+(\d+)\s*$/m.exec(pubspec);
  if (!m) throw new Error("apps/mobile/pubspec.yaml: version must be X.Y.Z+N");
  return { version: m[1], build: Number(m[2]) };
}

/** `mobile/vX.Y.Z` -> X.Y.Z. */
export function tagVersion(tag) {
  const m = /^mobile\/v(\d+\.\d+\.\d+)$/.exec(tag);
  if (!m) throw new Error(`tag '${tag}' is not mobile/vX.Y.Z`);
  return m[1];
}

/** -1, 0 or 1 for two X.Y.Z versions. */
export function compareVersions(a, b) {
  const pa = SEMVER.exec(a).slice(1).map(Number);
  const pb = SEMVER.exec(b).slice(1).map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

/**
 * Sections of a Keep a Changelog file: [{ name: "Unreleased" | "X.Y.Z", date, body }] in file order.
 * Throws on a malformed `## ` heading, a duplicate version or versions not in descending order.
 */
export function parseChangelog(text) {
  const lines = text.split("\n");
  if (lines[0] !== "# Changelog") throw new Error("CHANGELOG.md must start with '# Changelog'");
  const sections = [];
  let current = null;
  for (const line of lines) {
    if (line.startsWith("## ")) {
      const unreleased = /^## \[Unreleased\]$/.exec(line);
      const release = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(line);
      if (!unreleased && !release) {
        throw new Error(
          `CHANGELOG.md: '${line}' is not '## [Unreleased]' or '## [X.Y.Z] - YYYY-MM-DD'`,
        );
      }
      current = unreleased
        ? { name: "Unreleased", date: null, lines: [] }
        : { name: release[1], date: release[2], lines: [] };
      sections.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  const result = sections.map(({ lines: body, ...rest }) => ({
    ...rest,
    body: body.join("\n").trim(),
  }));
  if (
    result.filter((s) => s.name === "Unreleased").length !== 1 ||
    result[0]?.name !== "Unreleased"
  ) {
    throw new Error("CHANGELOG.md: one '## [Unreleased]' section must come first");
  }
  const versions = result.slice(1).map((s) => s.name);
  for (let i = 1; i < versions.length; i++) {
    if (compareVersions(versions[i - 1], versions[i]) <= 0) {
      throw new Error(
        `CHANGELOG.md: ${versions[i - 1]} must come after ${versions[i]}, newest first`,
      );
    }
  }
  for (const s of result.slice(1)) {
    if (!s.body) throw new Error(`CHANGELOG.md: section ${s.name} is empty`);
  }
  return result;
}

/** The body of the version's section; throws if there is none. */
export function releaseNotes(changelog, version) {
  const section = parseChangelog(changelog).find((s) => s.name === version);
  if (!section) throw new Error(`CHANGELOG.md has no section '## [${version}] - YYYY-MM-DD'`);
  return section.body;
}

/** Between releases pubspec carries the version of the latest section (before the first: none). */
export function lint(changelog, pubspec) {
  const latest = parseChangelog(changelog)[1];
  const { version } = pubspecVersion(pubspec);
  if (latest && latest.name !== version) {
    throw new Error(
      `pubspec.yaml has ${version}, the latest CHANGELOG.md section is ${latest.name}: a release PR changes both`,
    );
  }
}

/** The newest `mobile/v*` tag older than `version`, or null (the first release). */
export function previousTag(tags, version) {
  return (
    tags
      .map((tag) => /^mobile\/v(\d+\.\d+\.\d+)$/.exec(tag)?.[1])
      .filter((v) => v && compareVersions(v, version) < 0)
      .sort(compareVersions)
      .map((v) => `mobile/v${v}`)
      .pop() ?? null
  );
}

/** Everything a tag needs before the build: { version, build }. */
export function check(tag, changelog, pubspec) {
  const version = tagVersion(tag);
  const pub = pubspecVersion(pubspec);
  if (pub.version !== version) {
    throw new Error(`tag ${tag} but apps/mobile/pubspec.yaml has ${pub.version}+${pub.build}`);
  }
  releaseNotes(changelog, version);
  return pub;
}

export const STAGING_API_URL = "https://api.staging.sfa.octomatica.io";

/**
 * Adds the released version to App versions (`POST /api/admin/v1/app-releases`, ADR-0069 p. 7) as
 * a Platform admin, then signs out. One version covers both platforms (ADR-0069 p. 1). A version
 * already there (409) is left as it is: the step can be repeated. Returns "created" or "exists".
 */
export async function publishRelease(
  { apiUrl, email, password, version, build, notes, today },
  fetchImpl = fetch,
) {
  const base = `${apiUrl.replace(/\/$/, "")}/api/admin/v1`;
  const json = { "content-type": "application/json" };
  const login = await fetchImpl(`${base}/auth/login`, {
    method: "POST",
    headers: json,
    body: JSON.stringify({ email, password }),
  });
  if (!login.ok) throw new Error(`sign-in to ${apiUrl} failed: HTTP ${login.status}`);
  const session = await login.json();
  const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
  try {
    if (!session.user?.is_platform_admin) throw new Error(`${email} is not a Platform admin`);
    const created = await fetchImpl(`${base}/app-releases`, {
      method: "POST",
      headers: { ...json, authorization: `Bearer ${session.access_token}` },
      body: JSON.stringify({
        version,
        build,
        platforms: ["android", "ios"],
        status: "released",
        released_at: today,
        notes,
      }),
    });
    if (created.status === 409) return "exists";
    if (!created.ok) {
      throw new Error(`App versions: HTTP ${created.status} ${await created.text()}`);
    }
    return "created";
  } finally {
    // Ends the session at once instead of leaving a refresh token alive for weeks.
    await fetchImpl(`${base}/auth/logout`, {
      method: "POST",
      headers: cookie ? { cookie } : {},
    }).catch(() => {});
  }
}

const CHANGELOG = "apps/mobile/CHANGELOG.md";

/**
 * A reminder to add a CHANGELOG line, or null: the PR changes the app's code (apps/mobile/lib/,
 * without generated files) and leaves CHANGELOG.md alone. A refactoring nobody notices needs no line,
 * so CI only warns.
 */
export function changelogReminder(files) {
  if (files.includes(CHANGELOG)) return null;
  const code = files.filter(
    (f) =>
      f.startsWith("apps/mobile/lib/") &&
      !f.startsWith("apps/mobile/lib/api/generated/") &&
      !f.endsWith(".g.dart"),
  );
  if (code.length === 0) return null;
  return `${code.length} file(s) of apps/mobile/lib/ changed, ${CHANGELOG} did not: if people will notice the change in the app, add a line under ## [Unreleased]`;
}

async function main([command, arg]) {
  if (command === "reminder") {
    const files = execFileSync("git", ["diff", "--no-renames", "--name-only", `${arg}...HEAD`], {
      encoding: "utf8",
    })
      .split("\n")
      .filter(Boolean);
    const message = changelogReminder(files);
    if (message)
      console.log(
        process.env.GITHUB_ACTIONS
          ? `::warning file=${CHANGELOG},title=CHANGELOG::${message}`
          : `warning: ${message}`,
      );
    return;
  }

  const changelog = readFileSync("apps/mobile/CHANGELOG.md", "utf8");
  const pubspec = readFileSync("apps/mobile/pubspec.yaml", "utf8");
  switch (command) {
    case "check": {
      const { version, build } = check(arg ?? "", changelog, pubspec);
      const tags = execFileSync("git", ["tag", "--list", "mobile/v*"], { encoding: "utf8" })
        .split("\n")
        .filter(Boolean);
      console.log(`version=${version}`);
      console.log(`build=${build}`);
      console.log(`previous_tag=${previousTag(tags, version) ?? ""}`);
      return;
    }
    case "notes":
      console.log(releaseNotes(changelog, arg ?? ""));
      return;
    case "lint":
      lint(changelog, pubspec);
      console.log("apps/mobile/CHANGELOG.md and pubspec.yaml agree");
      return;
    case "publish": {
      const { version, build } = pubspecVersion(pubspec);
      for (const name of ["SFA_ADMIN_EMAIL", "SFA_ADMIN_PASSWORD"]) {
        if (!process.env[name]) throw new Error(`${name} is not set`);
      }
      const apiUrl = process.env.SFA_ADMIN_API_URL || STAGING_API_URL;
      const result = await publishRelease({
        apiUrl,
        email: process.env.SFA_ADMIN_EMAIL,
        password: process.env.SFA_ADMIN_PASSWORD,
        version,
        build,
        notes: releaseNotes(changelog, version),
        today: new Date().toISOString().slice(0, 10),
      });
      console.log(
        result === "created"
          ? `${version} (${build}) added to App versions on ${apiUrl}`
          : `${version} is already in App versions on ${apiUrl}: left as it is`,
      );
      return;
    }
    default:
      throw new Error(
        "usage: mobile-release.mjs check <tag> | notes <X.Y.Z> | lint | publish | reminder <base>",
      );
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`error: ${error.message}`);
    process.exit(1);
  });
}
