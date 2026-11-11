// Generates src/generated/ from the JSON Schemas in contracts/ (RFC-2, RFC-3 gate 2):
//   - visit-config.ts from visit-config.schema.json,
//   - visit-answers.ts from visit-answers.schema.json (ADR-0017),
//   - report-definition.ts from report-definition.schema.json (RFC-5, ADR-0063),
//   - chat-realtime.ts from chat-realtime.schema.json (the messenger WebSocket, ADR-0103),
//   - push.ts from push.schema.json (the data of a push notification, ADR-0118),
//   - order-webhook.ts from order-webhook.schema.json (the body of the webhook connector, ADR-0134),
//   - report-templates.ts from the standard report templates in report-templates/ (ADR-0066),
// each with TypeScript types (json-schema-to-typescript) and the schema itself as a constant, so
// the package builds Zod schemas without reading files (works in the browser).
// The result is committed; CI regenerates it and fails on any diff (scripts/ci/contracts-check.sh).
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "json-schema-to-typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * A schema without a type accepts any JSON value; json-schema-to-typescript would type it as an
 * object, so it gets the generator's own `tsType: unknown` (not in the contract itself).
 */
function anyAsUnknown(node) {
  if (Array.isArray(node)) return node.map(anyAsUnknown);
  if (node === null || typeof node !== "object") return node;
  const out = Object.fromEntries(Object.entries(node).map(([k, v]) => [k, anyAsUnknown(v)]));
  for (const props of [out.properties, out.$defs]) {
    for (const [name, s] of Object.entries(props ?? {})) {
      const typed = ["type", "$ref", "anyOf", "oneOf", "allOf", "enum", "const"].some(
        (k) => k in s,
      );
      if (!typed) props[name] = { ...s, tsType: "unknown" };
    }
  }
  return out;
}

const SCHEMAS = [
  { file: "visit-config", type: "VisitConfig", constant: "visitConfigJsonSchema" },
  { file: "visit-answers", type: "VisitAnswers", constant: "visitAnswersJsonSchema" },
  {
    file: "report-definition",
    type: "ReportContract",
    constant: "reportDefinitionJsonSchema",
  },
  { file: "chat-realtime", type: "ChatRealtime", constant: "chatRealtimeJsonSchema" },
  { file: "push", type: "Push", constant: "pushJsonSchema" },
  { file: "order-webhook", type: "OrderWebhook", constant: "orderWebhookJsonSchema" },
];

for (const { file, type, constant } of SCHEMAS) {
  const schemaPath = resolve(root, `../../contracts/${file}.schema.json`);
  const outPath = resolve(root, `src/generated/${file}.ts`);
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  const banner = [
    "// GENERATED CODE - DO NOT MODIFY BY HAND",
    `// Source: contracts/${file}.schema.json. Regenerate: pnpm --filter @sfa/config generate`,
  ].join("\n");

  const types = await compile(anyAsUnknown(structuredClone(schema)), type, {
    bannerComment: "",
    additionalProperties: false,
    unreachableDefinitions: true,
    style: { printWidth: 100 },
  });

  const body = `${banner}\n\n${types.trim()}\n\n/** The ${file.replace("-", " ")} JSON Schema, verbatim. */\nexport const ${constant} = ${JSON.stringify(schema, null, 2)};\n`;
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, body);
}

// Standard report templates (ADR-0066 п. 1): the API instantiates them for every project, so they
// ship with the code as data, by file name. `parseReportTemplate` checks them (tests).
const templatesDir = resolve(root, "../../contracts/report-templates");
const templateFiles = (await readdir(templatesDir)).filter((f) => f.endsWith(".json")).sort();
const templates = [];
for (const file of templateFiles) {
  templates.push(JSON.parse(await readFile(resolve(templatesDir, file), "utf8")));
}
await writeFile(
  resolve(root, "src/generated/report-templates.ts"),
  [
    "// GENERATED CODE - DO NOT MODIFY BY HAND",
    "// Source: contracts/report-templates/*.json. Regenerate: pnpm --filter @sfa/config generate",
    "",
    "/** The standard report templates, verbatim, by file name. */",
    `export const reportTemplatesJson: unknown[] = ${JSON.stringify(templates, null, 2)};`,
    "",
  ].join("\n"),
);

// Their texts in other languages (ADR-0094 п. 8): `i18n/<locale>.json`, by template key — the
// path of a text in the template (`title`, `views.0.metrics.1.label`) and its translation.
const textsDir = resolve(templatesDir, "i18n");
const textFiles = (await readdir(textsDir)).filter((f) => f.endsWith(".json")).sort();
const texts = {};
for (const file of textFiles) {
  texts[file.slice(0, -".json".length)] = JSON.parse(
    await readFile(resolve(textsDir, file), "utf8"),
  );
}
await writeFile(
  resolve(root, "src/generated/report-template-texts.ts"),
  [
    "// GENERATED CODE - DO NOT MODIFY BY HAND",
    "// Source: contracts/report-templates/i18n/*.json. Regenerate: pnpm --filter @sfa/config generate",
    "",
    "/** Texts of the standard report templates by language, template key and path, verbatim. */",
    `export const reportTemplateTextsJson: Record<string, Record<string, Record<string, string>>> = ${JSON.stringify(texts, null, 2)};`,
    "",
  ].join("\n"),
);
