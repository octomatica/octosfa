// Module boundaries (RFC-3, apps/api/CLAUDE.md): a module reaches another one only through its
// public service `modules/<name>/index.ts`, never through its internal files.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";

const modulesDir = fileURLToPath(new URL(".", import.meta.url));

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;

/** `<file> -> <import>` for every import into another module that bypasses its index.ts. */
function violations(files: Record<string, string>, root: string): string[] {
  const found: string[] = [];
  for (const [file, source] of Object.entries(files)) {
    const owner = relative(root, file).split(sep)[0];
    for (const [, spec] of source.matchAll(IMPORT)) {
      if (!spec?.startsWith(".")) continue;
      const target = relative(root, resolve(dirname(file), spec));
      const [module, ...rest] = target.split(sep);
      if (!module || module.startsWith("..") || module === owner || rest.length === 0) continue;
      if (rest.join("/") !== "index.ts") found.push(`${relative(root, file)} -> ${spec}`);
    }
  }
  return found;
}

async function sources(dir: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) continue;
    const path = join(entry.parentPath, entry.name);
    out[path] = await readFile(path, "utf8");
  }
  return out;
}

test("modules of the API import each other only through index.ts", async () => {
  expect(violations(await sources(modulesDir), modulesDir)).toEqual([]);
});

test("the check catches imports of internal files of another module", () => {
  const root = "/m";
  const files = {
    "/m/visits/service.ts": [
      `import { a } from "../projects/index.ts";`,
      `import { b } from "../projects/repository.ts";`,
      `import type { C } from "../auth/platform/tokens.ts";`,
      `const d = await import("../sync/outbox.ts");`,
      `import "../catalog/side-effect.ts";`,
      `import { e } from "./internal.ts";`,
      `import { f } from "../../app.ts";`,
      `import { g } from "@sfa/db";`,
    ].join("\n"),
    "/m/projects/platform/admin.ts": `import { h } from "../repository.ts";`,
  };
  expect(violations(files, root)).toEqual([
    "visits/service.ts -> ../projects/repository.ts",
    "visits/service.ts -> ../auth/platform/tokens.ts",
    "visits/service.ts -> ../sync/outbox.ts",
    "visits/service.ts -> ../catalog/side-effect.ts",
  ]);
});
