// First Platform admin (ADR-0002, S0-U6): `pnpm --filter @sfa/api auth:create-platform-admin`.
// Env: DATABASE_URL_PLATFORM, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_PASSWORD, PLATFORM_ADMIN_NAME.
import { runCreatePlatformAdmin } from "../src/modules/auth/index.ts";

process.exitCode = await runCreatePlatformAdmin({
  env: process.env,
  print: (line) => console.log(line),
});
