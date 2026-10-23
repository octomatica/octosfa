// GDPR operator command (task 7.5, ADR-0091): pnpm --filter @sfa/api gdpr:anonymize-user …
// On staging — service `gdpr` of infra/staging/compose.yaml, docs/runbooks/gdpr-requests.md.
// Env: DATABASE_URL_OWNER. Report by default; --execute asks for a typed confirmation.
import { createInterface } from "node:readline/promises";
import { runAnonymizeUser } from "../src/gdpr/commands.ts";

process.exitCode = await runAnonymizeUser(process.argv.slice(2), {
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
