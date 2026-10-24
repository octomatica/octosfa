// S0-A4 / S0-4: compatibility check of the mobile API on "before/after" fixtures.
// Needs oasdiff in PATH (CI: scripts/ci/install-oasdiff.sh). Locally without it the tests are
// skipped; in CI (CI=true) a missing oasdiff fails them.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const fixtures = join(here, "fixtures", "openapi-compat");
const base = join(fixtures, "base.yaml");

const hasOasdiff = spawnSync("oasdiff", ["--version"]).status === 0;
if (!hasOasdiff && process.env.CI) throw new Error("oasdiff is not installed");
const skip = hasOasdiff ? false : "oasdiff is not installed (brew install oasdiff)";

const breaking = (revision) =>
  spawnSync(join(here, "openapi-breaking.sh"), [base, revision], { encoding: "utf8" });

for (const kind of ["breaking", "compatible"]) {
  for (const file of readdirSync(join(fixtures, kind))) {
    test(`${kind}: ${file}`, { skip }, () => {
      const run = breaking(join(fixtures, kind, file));
      if (kind === "breaking") {
        assert.equal(run.status, 1, run.stdout + run.stderr);
        assert.match(run.stdout, /^error\t\[[a-z-]+\]/m);
      } else {
        assert.equal(run.status, 0, run.stdout + run.stderr);
      }
    });
  }
}

test("unchanged document is compatible", { skip }, () => {
  assert.equal(breaking(base).status, 0);
});

/** Temporary repository: commit `before` (path -> fixture, or null to skip), then apply `after`. */
function compat(before, after) {
  const repo = mkdtempSync(join(tmpdir(), "sfa-openapi-compat-"));
  try {
    const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
    const place = (files) => {
      mkdirSync(join(repo, "contracts", "openapi"), { recursive: true });
      for (const [name, source] of Object.entries(files)) {
        const target = join(repo, "contracts", "openapi", name);
        if (source === null) rmSync(target, { force: true });
        else copyFileSync(source, target);
      }
    };
    git("init", "-q");
    place(before);
    git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "base");
    place(after);
    return spawnSync(join(here, "openapi-compat.sh"), ["HEAD"], {
      cwd: repo,
      encoding: "utf8",
      env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
    });
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

const removed = join(fixtures, "breaking", "endpoint-removed.yaml");
const added = join(fixtures, "compatible", "endpoint-added.yaml");

test("compat: breaking change of mobile.yaml against the base commit fails", { skip }, () => {
  const run = compat({ "mobile.yaml": base }, { "mobile.yaml": removed });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /breaking change of the mobile API/);
});

test("compat: additions to mobile.yaml pass", { skip }, () => {
  const run = compat({ "mobile.yaml": base }, { "mobile.yaml": added });
  assert.equal(run.status, 0, run.stdout + run.stderr);
});

test("compat: deleting mobile.yaml fails", { skip }, () => {
  const run = compat({ "mobile.yaml": base }, { "mobile.yaml": null });
  assert.equal(run.status, 1, run.stdout + run.stderr);
});

test("compat: mobile.yaml absent in the base commit is new, nothing to compare", { skip }, () => {
  const run = compat({}, { "mobile.yaml": base });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /nothing to compare/);
});

test("compat: breaking change of admin.yaml is reported but does not fail", { skip }, () => {
  const run = compat(
    { "mobile.yaml": base, "admin.yaml": base },
    { "mobile.yaml": base, "admin.yaml": removed },
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /Admin API changes/);
  assert.match(run.stdout, /visits/);
});

test("ignored changes are only added codes of a visit rejection or of the messenger", () => {
  const lines = readFileSync(join(here, "oasdiff-ignore.txt"), "utf8")
    .split("\n")
    .filter((line) => line !== "" && !line.startsWith("#"));
  assert.ok(lines.length > 0);
  // ADR-0106 п. 5: `invalid_attachment` of ChatRejected, before any build talks to the messenger.
  const chat =
    /^(PUT \/api\/mobile\/v1\/projects\/\{projectId\}\/chats\/\{chatId\}\/messages\/\{messageId\}|POST \/api\/mobile\/v1\/projects\/\{projectId\}\/(chats\/\{chatId\}\/members|group-chats)) added the new `invalid_attachment` enum value to the `code` response property for the response status `(409|422)`$/;
  for (const line of lines) {
    if (chat.test(line)) continue;
    assert.match(
      line,
      // AnswerErrorCode values (ADR-0025 п. 9); VisitRejected codes only those of ADR-0040 п. 8 and ADR-0055 п. 8.
      /^PUT \/api\/mobile\/v1\/projects\/\{projectId\}\/visits\/\{visitId\} added the new (`[a-z_]+` enum value to the `errors\/items\/code`|`(edit_window_closed|invalid_cancellation|unknown_cancel_reason|unknown_task|invalid_task_results)` enum value to the `code`) response property for the response status `(409|422)`$/,
    );
  }
});
