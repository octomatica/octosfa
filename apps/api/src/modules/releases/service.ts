// Releases of the mobile app for the admin section «App versions» (task 7.6, ADR-0069 п. 7,
// 12–15): every admin role reads, Platform admin adds and edits; devices in use by version.
import type { AccountAccess, CurrentUser, DeviceVersion, MembershipRole } from "../auth/index.ts";
import { isOutdated, parseAppVersion } from "../sync/index.ts";
import {
  insertRelease,
  listReleases,
  type PlatformDatabase,
  type ReleaseFields,
  type ReleaseRow,
  updateRelease,
} from "./platform/store.ts";
import {
  type AppVersions,
  compareVersions,
  effectiveVersions,
  type StoredVersions,
  VersionCache,
} from "./versions.ts";

/** ADR-0069 п. 14: Project admin and the observer see the devices of their projects. */
const DEVICE_VIEWER_ROLES: readonly MembershipRole[] = ["project_admin", "observer"];

export interface ReleaseView extends ReleaseRow {
  /** The highest released version (badge «Latest»). */
  latest: boolean;
  /** Devices in use with this version (any build); `null` — the user sees no devices. */
  devicesOnVersion: number | null;
  /** Devices in use older than this version: the confirmation of a new minimum (ADR-0069 п. 15). */
  devicesBelowVersion: number | null;
}

export interface DevicesSummary {
  /** `all` — every project (Platform admin); `own` — the user's projects as Project admin or observer. */
  scope: "all" | "own";
  /** Devices in use older than the minimum, by project (the warning «3 devices need an update»). */
  belowMinimum: { projectId: string; devices: number }[];
}

export interface ReleaseList {
  /** By version, newest first. */
  releases: ReleaseView[];
  /** The minimum served now: the table's or `MIN_APP_VERSION`, whichever is higher. */
  minAppVersion: string;
  latestVersion: string | null;
  devices: DevicesSummary | null;
}

/** Why a write is refused; the rights are the route guard's (Platform admin). */
export type ReleaseRefusal =
  | "not_found"
  | "version_taken"
  | "build_taken"
  | "released_at_required"
  | "minimum_not_released"
  | "minimum_stays_released";

export type ReleaseResult = { ok: true; value: ReleaseRow } | { ok: false; reason: ReleaseRefusal };

export interface ReleasesDeps {
  db: PlatformDatabase;
  accounts: Pick<AccountAccess, "deviceVersions">;
  /** `MIN_APP_VERSION`, `0.0.0` when unset. */
  floor: string;
  /** A failed read of the versions for mobile responses (logged by the caller). */
  onVersionsError?: (err: unknown) => void;
  /** Clock of the version cache; tests move it. */
  nowMs?: () => number;
}

const byVersionDesc = (a: ReleaseRow, b: ReleaseRow) => compareVersions(b.version, a.version);

/** The minimum and the latest released version of the rows. */
export function storedVersions(rows: readonly ReleaseRow[]): StoredVersions {
  const released = rows.filter((r) => r.status === "released").sort(byVersionDesc);
  return {
    min: rows.find((r) => r.minSupported)?.version,
    latest: released[0]?.version,
  };
}

/** `MAJOR.MINOR.PATCH` of an app version as reported; `undefined` — not a version. */
function release(appVersion: string): string | undefined {
  const v = parseAppVersion(appVersion);
  return v && `${v[0]}.${v[1]}.${v[2]}`;
}

/** The refusal of fields that break a rule of ADR-0069 п. 15 (the table checks them too). */
function checkFields(fields: ReleaseFields, change: Partial<ReleaseFields>, wasMinimum: boolean) {
  if (fields.status === "released" && fields.releasedAt === null) {
    return "released_at_required" as const;
  }
  if (fields.minSupported && fields.status !== "released") {
    return wasMinimum && change.minSupported === undefined
      ? ("minimum_stays_released" as const)
      : ("minimum_not_released" as const);
  }
  return undefined;
}

function uniqueViolation(err: unknown): "version_taken" | "build_taken" | undefined {
  for (let e = err; e instanceof Error; e = e.cause) {
    const { code, constraint } = e as Error & { code?: unknown; constraint?: unknown };
    if (code !== "23505") continue;
    if (constraint === "app_release_version_unique") return "version_taken";
    if (constraint === "app_release_build_unique") return "build_taken";
  }
  return undefined;
}

export class ReleasesService {
  private readonly deps: ReleasesDeps;
  readonly versions: VersionCache;

  constructor(deps: ReleasesDeps) {
    this.deps = deps;
    this.versions = new VersionCache(async () => storedVersions(await listReleases(deps.db)), {
      floor: deps.floor,
      ...(deps.onVersionsError ? { onError: deps.onVersionsError } : {}),
      ...(deps.nowMs ? { now: deps.nowMs } : {}),
    });
  }

  /** The versions of mobile responses, cached (ADR-0069 п. 4). */
  current(): Promise<AppVersions> {
    return this.versions.current();
  }

  async list(user: CurrentUser): Promise<ReleaseList> {
    const projects = user.isPlatformAdmin
      ? undefined
      : [
          ...new Set(
            user.memberships
              .filter((m) => DEVICE_VIEWER_ROLES.includes(m.role))
              .map((m) => m.projectId),
          ),
        ];
    const [rows, devices] = await Promise.all([
      listReleases(this.deps.db),
      projects?.length === 0
        ? Promise.resolve(undefined)
        : this.deps.accounts.deviceVersions(projects),
    ]);
    const stored = storedVersions(rows);
    const { min, latest } = effectiveVersions(stored, this.deps.floor);
    const count = (match: (d: DeviceVersion) => boolean) =>
      devices ? devices.filter(match).reduce((n, d) => n + d.devices, 0) : null;
    const below = new Map<string, number>();
    for (const d of devices ?? []) {
      if (isOutdated(d.appVersion, min))
        below.set(d.projectId, (below.get(d.projectId) ?? 0) + d.devices);
    }
    return {
      releases: rows.sort(byVersionDesc).map((r) => ({
        ...r,
        latest: r.version === latest,
        devicesOnVersion: count((d) => release(d.appVersion) === r.version),
        devicesBelowVersion: count((d) => isOutdated(d.appVersion, r.version)),
      })),
      minAppVersion: min,
      latestVersion: latest ?? null,
      devices: devices
        ? {
            scope: projects === undefined ? "all" : "own",
            belowMinimum: [...below].map(([projectId, n]) => ({ projectId, devices: n })),
          }
        : null,
    };
  }

  async create(fields: ReleaseFields): Promise<ReleaseResult> {
    const refused = checkFields(fields, fields, false);
    if (refused) return { ok: false, reason: refused };
    try {
      const row = await insertRelease(this.deps.db, fields);
      this.versions.invalidate();
      return { ok: true, value: row };
    } catch (err) {
      const taken = uniqueViolation(err);
      if (taken) return { ok: false, reason: taken };
      throw err;
    }
  }

  async update(id: string, change: Partial<ReleaseFields>): Promise<ReleaseResult> {
    try {
      const result = await updateRelease(this.deps.db, id, change, (merged, current) =>
        checkFields(merged, change, current.minSupported),
      );
      if (!result) return { ok: false, reason: "not_found" };
      if ("refused" in result) return { ok: false, reason: result.refused };
      this.versions.invalidate();
      return { ok: true, value: result.row };
    } catch (err) {
      const taken = uniqueViolation(err);
      if (taken) return { ok: false, reason: taken };
      throw err;
    }
  }
}
