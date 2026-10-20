// Operator command (task 3.10, ADR-0037): pnpm --filter @sfa/api auth:list-devices <email>
// Env: DATABASE_URL_PLATFORM.
import { runListDevices } from "../src/modules/auth/index.ts";

process.exitCode = await runListDevices(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
});
