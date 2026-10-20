// Operator command (task 3.10, ADR-0037): pnpm --filter @sfa/api auth:reactivate-user <email>
// Env: DATABASE_URL_PLATFORM. Security events go to stderr as JSON (no tokens, no email).
import { createLogger } from "../src/logger.ts";
import { runReactivateUser } from "../src/modules/auth/index.ts";

process.exitCode = await runReactivateUser(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
  log: createLogger("info", process.stderr),
});
