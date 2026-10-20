// Operator command (task 3.10, ADR-0037): pnpm --filter @sfa/api auth:reactivate-user <email>
// Env: DATABASE_URL_PLATFORM.
import { runReactivateUser } from "../src/modules/auth/index.ts";

process.exitCode = await runReactivateUser(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
});
