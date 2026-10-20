// Operator command (task 3.10, ADR-0037): pnpm --filter @sfa/api auth:revoke-device <email> <device id>
// Env: DATABASE_URL_PLATFORM.
import { runRevokeDevice } from "../src/modules/auth/index.ts";

process.exitCode = await runRevokeDevice(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
});
