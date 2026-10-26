// GDPR operator command (task L.4, ADR-0124 п. 11): pnpm --filter @sfa/api gdpr:export-location-data …
// On staging — service `gdpr` of infra/staging/compose.yaml, docs/runbooks/gdpr-requests.md.
// Env: DATABASE_URL_OWNER. Changes nothing; writes the location log of a person to a CSV in --out.
import { runExportLocationData } from "../src/gdpr/commands.ts";

process.exitCode = await runExportLocationData(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
  ask: async () => "",
});
