// GDPR operator command (ADR-0096): pnpm --filter @sfa/api gdpr:delete-client-data …
// On staging — service `gdpr` of infra/staging/compose.yaml, docs/runbooks/gdpr-requests.md.
// Env: DATABASE_URL_OWNER, S3_*. Report by default; --execute asks for a typed confirmation.
import { createInterface } from "node:readline/promises";
import { runDeleteClientData } from "../src/gdpr/commands.ts";

process.exitCode = await runDeleteClientData(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
  async ask(question) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      return await rl.question(question);
    } catch {
      return "";
    } finally {
      rl.close();
    }
  },
});
