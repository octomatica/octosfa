// GDPR operator command (task M.7, ADR-0100 п. 10, ADR-0107): pnpm --filter @sfa/api gdpr:export-chat-data …
// On staging — service `gdpr` of infra/staging/compose.yaml, docs/runbooks/gdpr-requests.md.
// Env: DATABASE_URL_OWNER, S3_*. Changes nothing; writes the chat data of a person to --out.
import { runExportChatData } from "../src/gdpr/commands.ts";

process.exitCode = await runExportChatData(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
  ask: async () => "",
});
