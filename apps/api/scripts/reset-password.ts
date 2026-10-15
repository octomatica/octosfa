// Password reset by an operator (ADR-0002, S0-U11):
//   NEW_PASSWORD=… pnpm --filter @sfa/api auth:reset-password <email>
//   pnpm --filter @sfa/api auth:reset-password <email> < password-file
// Env: DATABASE_URL_PLATFORM. The password is never an argument (it would show in `ps`).
import { text } from "node:stream/consumers";
import { runResetPassword } from "../src/modules/auth/index.ts";

process.exitCode = await runResetPassword(process.argv.slice(2), {
  env: process.env,
  print: (line) => console.log(line),
  readStdin: () => (process.stdin.isTTY ? Promise.resolve("") : text(process.stdin)),
});
