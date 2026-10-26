// The location log of a project (task L.3, ADR-0124): the batch from the phone, «Карта дня» of the
// admin and the settings «Журнал координат». The switch and the term live on the project
// (`projectSettings` of `projects`); who sees whom — `orgStructure`.
import type { Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type {
  AdminProjectScope,
  AdminRole,
  LocationLogSettings,
  LocationLogSettingsChange,
  OrgStructure,
  ProjectSettings,
} from "../projects/index.ts";
import { type DayPoint, dayPoints, insertPoints, type NewPoint } from "./repository.ts";
import {
  correctedTime,
  type PointInput,
  type SkipReason,
  skipReason,
  storedAccuracy,
} from "./rules.ts";

/** Points in one request from the phone (ADR-0124 п. 6). */
export const MAX_BATCH = 500;

/** Points of one day the admin gets at most; more — `truncated`. */
export const MAX_DAY_POINTS = 2000;

/** Who sees «Карта дня» (В3): the Project admin — the project, a supervisor — their subtree. */
export const LOCATION_VIEWER_ROLES: readonly AdminRole[] = ["project_admin", "supervisor"];

/** Who sees and changes the settings «Журнал координат» (В1, В2), as the other project settings. */
export const LOCATION_SETTINGS_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** Bounds of the term in days (В2, the check of the column). */
export const LOCATION_RETENTION_DAYS = { min: 7, max: 365 } as const;

export type Failure = "forbidden" | "not_found" | "location_log_disabled";

export type Result<T> = { ok: true; value: T } | { ok: false; reason: Failure };

const fail = (reason: Failure) => ({ ok: false, reason }) as const;

/** The answer to a batch: every point is in exactly one of the counts. */
export interface BatchResult {
  accepted: number;
  /** Stored before (a repeat after a lost answer) or twice in the batch. */
  duplicates: number;
  /** Impossible values, or the log of the project is off. */
  skipped: number;
}

export interface DayResult {
  timezone: string;
  points: DayPoint[];
  truncated: boolean;
}

export interface LocationDeps {
  appDb: {
    withContext<T>(
      ctx: { tenantId: string; projectId: string; userId: string },
      fn: (tx: Transaction) => Promise<T>,
    ): Promise<T>;
  };
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  org: Pick<OrgStructure, "subtree" | "member">;
  settings: Pick<ProjectSettings, "locationLog" | "setLocationLog" | "timezone">;
  now: () => Date;
}

export class LocationService {
  private readonly deps: LocationDeps;

  constructor(deps: LocationDeps) {
    this.deps = deps;
  }

  /**
   * Stores the points of the signed-in staff member in their mobile project (ADR-0124 п. 6, 7).
   * The switch is read under a share lock: once turning it off commits, nothing more is stored.
   */
  async upload(
    user: CurrentUser,
    projectId: string,
    points: readonly PointInput[],
    deviceTime: Date,
    log: FastifyBaseLogger,
  ): Promise<Result<BatchResult>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return fail("forbidden");
    const receivedAt = this.deps.now();
    const clockSkewMs = deviceTime.getTime() - receivedAt.getTime();
    const result = await this.deps.appDb.withContext(ctx, async (tx) => {
      const settings = await this.deps.settings.locationLog(tx, projectId, { share: true });
      if (!settings) throw new Error(`project ${projectId} not visible in its context`);
      if (!settings.enabled) {
        return { accepted: 0, duplicates: 0, skipped: points.length, reasons: {}, off: true };
      }
      const bounds = {
        deviceTime,
        clockSkewMs,
        oldest: new Date(receivedAt.getTime() - settings.retentionDays * 86_400_000),
      };
      const reasons: Partial<Record<SkipReason, number>> = {};
      const kept: NewPoint[] = [];
      for (const p of points) {
        const reason = skipReason(p, bounds);
        if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
        else
          kept.push({
            ...p,
            ...ctx,
            accuracyM: storedAccuracy(p.accuracyM),
            measuredAt: correctedTime(p.measuredAt, clockSkewMs),
            clockSkewMs,
          });
      }
      const accepted = await insertPoints(tx, kept);
      return {
        accepted,
        duplicates: kept.length - accepted,
        skipped: points.length - kept.length,
        reasons,
        off: false,
      };
    });
    const { reasons, off, ...counts } = result;
    // Counts and the skew only: never a coordinate (ADR-0124, personal data).
    log.info(
      { user_id: user.id, clock_skew_ms: clockSkewMs, ...counts, skip_reasons: reasons, off },
      "location.points",
    );
    return { ok: true, value: counts };
  }

  /**
   * Points of `userId` on `date` of the project's time zone (ADR-0124 п. 12). Hidden while the log
   * is off (В6); a person out of the supervisor's subtree, or not a member, — 404.
   */
  async day(
    user: CurrentUser,
    projectId: string,
    userId: string,
    date: string,
  ): Promise<Result<DayResult>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!LOCATION_VIEWER_ROLES.includes(scope.role)) return fail("forbidden");
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    return this.deps.appDb.withContext(ctx, async (tx) => {
      const settings = await this.deps.settings.locationLog(tx, projectId);
      if (!settings) throw new Error(`project ${projectId} not visible in its context`);
      if (!settings.enabled) return fail("location_log_disabled");
      const visible =
        scope.role === "supervisor"
          ? (await this.deps.org.subtree(tx, projectId, user.id)).includes(userId)
          : (await this.deps.org.member(tx, projectId, userId)) !== undefined;
      if (!visible) return fail("not_found");
      const timezone = await this.deps.settings.timezone(tx, projectId);
      if (timezone === undefined) throw new Error(`project ${projectId} not visible`);
      const rows = await dayPoints(tx, projectId, userId, date, timezone, MAX_DAY_POINTS + 1);
      return {
        ok: true,
        value: {
          timezone,
          points: rows.slice(0, MAX_DAY_POINTS),
          truncated: rows.length > MAX_DAY_POINTS,
        },
      } as const;
    });
  }

  async settings(
    user: CurrentUser,
    projectId: string,
    change?: LocationLogSettingsChange,
  ): Promise<Result<LocationLogSettings>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!LOCATION_SETTINGS_ROLES.includes(scope.role)) return fail("forbidden");
    const ctx = { tenantId: scope.tenantId, projectId, userId: user.id };
    const value = await this.deps.appDb.withContext(ctx, (tx) =>
      change
        ? this.deps.settings.setLocationLog(tx, projectId, change)
        : this.deps.settings.locationLog(tx, projectId),
    );
    if (!value) throw new Error(`project ${projectId} not visible in its context`);
    return { ok: true, value };
  }
}
