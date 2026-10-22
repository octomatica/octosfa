// S0-D5 (code part, ADR-0001): only `auth`, the platform part of `projects` and `access-log`
// (ADR-0085) in apps/api may import the sfa_platform pool. Runs the repository Biome config against probe files laid out
// like the monorepo; `pnpm lint` of each package applies the same rule in CI.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, expect, test } from "vitest";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "sfa-import-rule-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const PLATFORM = `import { createPlatformDatabase } from "@sfa/db/platform";\n\nexport const x = createPlatformDatabase;\n`;
const RELATIVE = `import { createPlatformDatabase } from "../../../../../packages/db/src/platform.ts";\n\nexport const x = createPlatformDatabase;\n`;
const MAIN = `import { createAppDatabase } from "@sfa/db";\n\nexport const x = createAppDatabase;\n`;

const probes: Record<string, string> = {
  "apps/api/src/modules/auth/service.ts": PLATFORM,
  "apps/api/src/modules/projects/platform/service.ts": PLATFORM,
  "apps/api/src/modules/access-log/repository.ts": PLATFORM,
  "apps/api/src/modules/projects/service.ts": PLATFORM,
  "apps/api/src/modules/visits/service.ts": PLATFORM,
  "apps/api/src/modules/visits/relative.ts": RELATIVE,
  "apps/api/src/modules/visits/app-pool.ts": MAIN,
  "apps/worker/src/jobs.ts": PLATFORM,
  "apps/admin/src/main.ts": PLATFORM,
};

test("importing the sfa_platform pool outside auth, projects/platform and access-log is a lint error", () => {
  const config = JSON.parse(readFileSync(join(repo, "biome.json"), "utf8"));
  delete config.$schema;
  config.vcs = { enabled: false };
  writeFileSync(join(tmp, "biome.json"), JSON.stringify(config));
  for (const [path, source] of Object.entries(probes)) {
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), source);
  }

  const biome = join(repo, "node_modules", ".bin", "biome");
  let output: string;
  try {
    output = execFileSync(biome, ["lint", "--reporter=json", "."], {
      cwd: tmp,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch (e) {
    output = (e as { stdout: string }).stdout;
  }
  const report = JSON.parse(output) as {
    diagnostics: { category: string; location: { path: string | { file: string } } }[];
  };
  const flagged = report.diagnostics
    .filter((d) => d.category === "lint/style/noRestrictedImports")
    .map((d) => (typeof d.location.path === "string" ? d.location.path : d.location.path.file))
    .sort();

  expect(flagged).toEqual([
    "apps/admin/src/main.ts",
    "apps/api/src/modules/projects/service.ts",
    "apps/api/src/modules/visits/relative.ts",
    "apps/api/src/modules/visits/service.ts",
    "apps/worker/src/jobs.ts",
  ]);
});
