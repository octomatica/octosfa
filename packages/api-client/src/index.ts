// The only hand-written file of the package: the typed client over the generated types.
// Types come from src/generated/admin.ts (`pnpm --filter @sfa/api-client generate`, never by hand).
import createClient, { type ClientOptions } from "openapi-fetch";
import type { paths } from "./generated/admin";

export type { components, operations, paths } from "./generated/admin";

/** Client of the admin API (`/api/admin/v1`, contracts/openapi/admin.yaml). */
export function createAdminClient(options?: ClientOptions) {
  return createClient<paths>(options);
}

export type AdminClient = ReturnType<typeof createAdminClient>;
