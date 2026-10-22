// Photo retention of a project (task 7.4, RFC-0 «Масштаб», В3, ADR-0086): the term in months, when
// the next photos go, and its change. A change moves `expires_at` of every photo not deleted yet from
// its upload time; a shorter term deletes nothing earlier than 14 days from now. The worker deletes
// the files (apps/worker/src/retention). Only Platform admin and the Project admin see and change
// it: the term is part of the agency's contract with the client, not the observer's business.
import { lockChangeSeq, type SQL, sql, type Transaction } from "@sfa/db";
import type { CurrentUser } from "../auth/index.ts";
import type { AdminProjectScope, AdminRole, ProjectSettings } from "../projects/index.ts";
import type { VisitTasks } from "../tasks/index.ts";
import type { AdminResult } from "./admin.ts";
import type { ProjectContext } from "./repository.ts";

/** Who sees and changes the retention (В3). */
export const RETENTION_ROLES: readonly AdminRole[] = ["platform_admin", "project_admin"];

/** В3: a shorter retention deletes nothing earlier than this many days after the change. */
export const SHORTEN_DELAY_DAYS = 14;

/** Bounds of the term in months: at least a month, at most 10 years. */
export const RETENTION_MONTHS = { min: 1, max: 120 } as const;

/** A day of deletion in the project's time zone and the photos deleted on it. */
export interface DeletionDay {
  /** `YYYY-MM-DD` in the project's time zone. */
  date: string;
  count: number;
}

export interface PhotoRetention {
  months: number;
  /** Some photo of the project was already deleted: the reminder before the first deletion is over. */
  deletionStarted: boolean;
  /** The earliest day photos not deleted yet are due; `null` — none is uploaded. */
  nextDeletion: DeletionDay | null;
}

export interface RetentionPreview {
  months: number;
  /** The new term is shorter: the admin app asks to confirm. */
  shorter: boolean;
  /**
   * Photos the new term makes due within 14 days, all deleted on that day (`SHORTEN_DELAY_DAYS`
   * from now); `null` — none.
   */
  soon: DeletionDay | null;
  /** The first day of deletion under the new term (as `PhotoRetention.nextDeletion`). */
  nextDeletion: DeletionDay | null;
}

export interface RetentionDeps {
  appDb: { withContext<T>(ctx: ProjectContext, fn: (tx: Transaction) => Promise<T>): Promise<T> };
  settings: Pick<ProjectSettings, "photoRetentionMonths" | "setPhotoRetentionMonths" | "timezone">;
  tasks: Pick<VisitTasks, "moveExampleExpiry">;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  now: () => Date;
}

const fail = (reason: "not_found" | "forbidden") => ({ ok: false, reason }) as const;

/** The new term of a photo: from the upload, never earlier than `earliest` unless already so. */
const movedTerm =
  (uploaded: ReturnType<typeof sql>, term: ReturnType<typeof sql>) =>
  (months: number, earliest: Date) =>
    sql`GREATEST(${uploaded} + make_interval(months => ${months}::int),
                 LEAST(${term}, ${earliest.toISOString()}::timestamptz))`;

const photoTerm = movedTerm(sql`uploaded_at`, sql`expires_at`);

export class PhotoRetentionService {
  private readonly deps: RetentionDeps;

  constructor(deps: RetentionDeps) {
    this.deps = deps;
  }

  private async context(
    user: CurrentUser,
    projectId: string,
  ): Promise<AdminResult<ProjectContext>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (!RETENTION_ROLES.includes(scope.role)) return fail("forbidden");
    return { ok: true, value: { tenantId: scope.tenantId, projectId, userId: user.id } };
  }

  private earliest(): Date {
    return new Date(this.deps.now().getTime() + SHORTEN_DELAY_DAYS * 86_400_000);
  }

  async get(user: CurrentUser, projectId: string): Promise<AdminResult<PhotoRetention>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    return {
      ok: true,
      value: await this.deps.appDb.withContext(ctx.value, (tx) => this.summary(tx, projectId)),
    };
  }

  async preview(
    user: CurrentUser,
    projectId: string,
    months: number,
  ): Promise<AdminResult<RetentionPreview>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    const earliest = this.earliest();
    return {
      ok: true,
      value: await this.deps.appDb.withContext(ctx.value, async (tx) => {
        const current = await this.deps.settings.photoRetentionMonths(tx, projectId);
        const timezone = await this.deps.settings.timezone(tx, projectId);
        if (current === undefined || timezone === undefined) {
          throw new Error(`project ${projectId} not visible in its context`);
        }
        // Photos due within 14 days under the new term that were not due so soon before.
        const { rows } = await tx.execute<{ count: number }>(sql`
          SELECT count(*)::int AS count FROM photo
           WHERE project_id = ${projectId} AND expires_at IS NOT NULL AND deleted_at IS NULL
             AND expires_at > ${earliest.toISOString()}::timestamptz
             AND ${photoTerm(months, earliest)} <= ${earliest.toISOString()}::timestamptz`);
        const count = rows[0]?.count ?? 0;
        return {
          months,
          shorter: months < current,
          soon: count > 0 ? { date: localDay(earliest, timezone), count } : null,
          nextDeletion: await nextDeletion(
            tx,
            projectId,
            timezone,
            this.deps.now(),
            photoTerm(months, earliest),
          ),
        };
      }),
    };
  }

  async set(
    user: CurrentUser,
    projectId: string,
    months: number,
  ): Promise<AdminResult<PhotoRetention>> {
    const ctx = await this.context(user, projectId);
    if (!ctx.ok) return ctx;
    const earliest = this.earliest();
    return {
      ok: true,
      value: await this.deps.appDb.withContext(ctx.value, async (tx) => {
        // Example photos live in `visit_task`, a synchronised table: its lock first (ADR-0019).
        await lockChangeSeq(tx, projectId);
        const previous = await this.deps.settings.setPhotoRetentionMonths(tx, projectId, months);
        if (previous === undefined)
          throw new Error(`project ${projectId} not visible in its context`);
        if (previous !== months) {
          await tx.execute(sql`
            UPDATE photo SET expires_at = ${photoTerm(months, earliest)}
             WHERE project_id = ${projectId} AND expires_at IS NOT NULL AND deleted_at IS NULL`);
          await this.deps.tasks.moveExampleExpiry(tx, months, earliest);
        }
        return this.summary(tx, projectId);
      }),
    };
  }

  private async summary(tx: Transaction, projectId: string): Promise<PhotoRetention> {
    const months = await this.deps.settings.photoRetentionMonths(tx, projectId);
    const timezone = await this.deps.settings.timezone(tx, projectId);
    if (months === undefined || timezone === undefined) {
      throw new Error(`project ${projectId} not visible in its context`);
    }
    // By `photo_deleted_idx`: no scan of the photos of the project.
    const { rows } = await tx.execute<{ started: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM photo
                      WHERE project_id = ${projectId} AND deleted_at IS NOT NULL) AS started`);
    return {
      months,
      deletionStarted: rows[0]?.started ?? false,
      nextDeletion: await nextDeletion(tx, projectId, timezone, this.deps.now(), sql`expires_at`),
    };
  }
}

/**
 * The first day of deletion by `term` (an expression over the photo row) and the photos deleted up
 * to its end, in the time zone of the project; a term already past (the worker has not reached it
 * yet) counts as `now`.
 */
async function nextDeletion(
  tx: Transaction,
  projectId: string,
  timezone: string,
  now: Date,
  term: SQL,
): Promise<DeletionDay | null> {
  // Over `photo_retention_idx` when `term` is `expires_at`: no scan of the photos of the project.
  const { rows } = await tx.execute<{ day: string; count: number }>(sql`
    SELECT next.day::text AS day,
           (SELECT count(*)::int FROM photo
             WHERE project_id = ${projectId} AND expires_at IS NOT NULL AND deleted_at IS NULL
               AND ${term} < (next.day + 1)::timestamp AT TIME ZONE ${timezone}) AS count
      FROM (SELECT min(${term}) AS at FROM photo
             WHERE project_id = ${projectId} AND expires_at IS NOT NULL AND deleted_at IS NULL) first,
           LATERAL (SELECT (greatest(first.at, ${now.toISOString()}::timestamptz) AT TIME ZONE ${timezone})::date AS day
                     WHERE first.at IS NOT NULL) next`);
  const row = rows[0];
  return row ? { date: row.day, count: row.count } : null;
}

/** `YYYY-MM-DD` of `at` in `timezone`. */
function localDay(at: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}
