// Generates src/generated/ from contracts/visit-config.schema.json (RFC-2, RFC-3 gate 2):
//   - visit-config.ts: TypeScript types (json-schema-to-typescript) and the schema itself as a
//     constant, so the package builds the Zod schema without reading files (works in the browser).
// The result is committed; CI regenerates it and fails on any diff (scripts/ci/contracts-check.sh).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const schemaPath = resolve(root, "../../contracts/visit-config.schema.json");
const outPath = resolve(root, "src/generated/visit-config.ts");

const schema = JSON.parse(await readFile(schemaPath, "utf8"));
const banner = [
  "// GENERATED CODE - DO NOT MODIFY BY HAND",
  "// Source: contracts/visit-config.schema.json. Regenerate: pnpm --filter @sfa/config generate",
].join("\n");

const types = await compile(structuredClone(schema), "VisitConfig", {
  bannerComment: "",
  additionalProperties: false,
  unreachableDefinitions: true,
  style: { printWidth: 100 },
});

const body = `${banner}\n\n${types.trim()}\n\n/** The visit config JSON Schema, verbatim. */\nexport const visitConfigJsonSchema = ${JSON.stringify(schema, null, 2)};\n`;
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, body);
