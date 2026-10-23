// Module `releases`: releases of the mobile app (task 7.6, ADR-0069 п. 4–7, 12–15) — the table
// `app_release` through sfa_platform, the admin API of the section «App versions», and the minimum
// and the latest version every mobile response tells (`X-Min-App-Version`, `X-Latest-App-Version`).
// This file is the public service of the module: other modules import only from here, never its
// internal files or tables (checked by src/modules/boundaries.test.ts).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import type { AccountAccess, Auth, AuthDatabase } from "../auth/index.ts";
import type { ProjectNames } from "../projects/index.ts";
import { NO_MINIMUM_APP_VERSION } from "../sync/index.ts";
import { adminRoutes } from "./routes.ts";
import { ReleasesService } from "./service.ts";
import type { AppVersions } from "./versions.ts";

export { type AppVersions, VERSIONS_TTL_MS } from "./versions.ts";

/** Response header of every mobile response: the highest released version (ADR-0069 п. 6). */
export const LATEST_APP_VERSION_HEADER = "x-latest-app-version";

export interface ReleasesOptions {
  /** The sfa_platform pool of `auth`: the table is shared by every client (ADR-0069 п. 4). */
  db: AuthDatabase;
  auth: Auth;
  /** Devices in use by version (`auth.accounts`). */
  accounts: Pick<AccountAccess, "deviceVersions">;
  /** Names of projects for the warning «devices need an update» (`projects`). */
  projects: ProjectNames;
  /** `MIN_APP_VERSION` (ADR-0044): the floor of the minimum; unset — `0.0.0`. */
  minAppVersion?: string | undefined;
  /** A failed read of the versions for mobile responses; the last known ones stay. */
  onVersionsError?: (err: unknown) => void;
  /** Clock of the version cache in milliseconds; tests move it. */
  nowMs?: () => number;
}

export interface Releases {
  /** `GET`/`POST /app-releases`, `PATCH /app-releases/{releaseId}` under the admin prefix. */
  adminRoutes: FastifyPluginAsyncZod;
  /**
   * The minimum (the higher of the minimum supported release and `MIN_APP_VERSION`) and the latest
   * released version, read at most once a minute; never rejects (ADR-0069 п. 4, 6).
   */
  versions(): Promise<AppVersions>;
}

export function createReleases(options: ReleasesOptions): Releases {
  const service = new ReleasesService({
    db: options.db,
    accounts: options.accounts,
    projects: options.projects,
    floor: options.minAppVersion ?? NO_MINIMUM_APP_VERSION,
    ...(options.onVersionsError ? { onVersionsError: options.onVersionsError } : {}),
    ...(options.nowMs ? { nowMs: options.nowMs } : {}),
  });
  return {
    adminRoutes: adminRoutes(service, options.auth),
    versions: () => service.current(),
  };
}
