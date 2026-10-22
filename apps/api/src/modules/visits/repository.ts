// Tables `visit`, `answer` and `photo` through the sfa_app pool. Every query runs in `withContext`
// with the tenant and project of the request, so RLS hides the rows of other projects (ADR-0001).
import {
  type AppDatabase,
  and,
  answer,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  notInArray,
  photo,
  type SessionContext,
  type SQL,
  sql,
  type Transaction,
  visit,
  visitRejection,
} from "@sfa/db";
import { reportsOutbox } from "../reports/index.ts";

/** Context of a project: both ids are required by the RLS policies of these tables. */
export type ProjectContext = SessionContext & { tenantId: string; projectId: string };

export interface PhotoRow {
  id: string;
  visitId: string;
  /** Partition key, `YYYY-MM-DD`. */
  localDate: string;
  /** `null` — a photo of a task result (ADR-0050 п. 4, received from task 4.7). */
  questionKey: string | null;
  /** SKU of the answer the photo is in (ADR-0027 п. 5); `null` — a single block. */
  productId: string | null;
  storageKey: string;
  takenAt: Date;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  source: "camera" | "gallery";
  uploadStatus: "pending" | "uploaded";
  sizeBytes: number | null;
  sha256: string | null;
  uploadedAt: Date | null;
  expiresAt: Date | null;
  /** The worker deleted the file by retention (task 7.4, ADR-0086); the row stays. */
  deletedAt: Date | null;
}

/** A photo with the author of its visit. */
export interface OwnedPhoto extends PhotoRow {
  visitUserId: string;
}

export interface VisitRow {
  id: string;
  userId: string;
  outletId: string;
  configVersion: number;
  /** ADR-0017. */
  templateKey: string;
  status: "in_progress" | "completed" | "cancelled";
  startedAt: Date;
  startedLatitude: number | null;
  startedLongitude: number | null;
  startedAccuracyM: number | null;
  finishedAt: Date | null;
  finishedLatitude: number | null;
  finishedLongitude: number | null;
  finishedAccuracyM: number | null;
  /** Local date of the outlet at the start (ADR-0003), `YYYY-MM-DD`. */
  localDate: string;
  deviceTime: Date;
  receivedAt: Date;
  revision: number;
  /** The planned visit of the same user, outlet and date; `null` — unplanned (ADR-0036 п. 1). */
  visitPlanId: string | null;
  /** By the device's monotonic clock (Г4); `null` — builds without it. */
  durationSeconds: number | null;
  /** From the start to the outlet, set at reception (Г3); `null` — no coordinates. */
  distanceM: number | null;
  outsideGeofence: boolean | null;
  /** Reception of the latest correction; `null` — never corrected. */
  correctedAt: Date | null;
  /** Set exactly when the status is `cancelled` (comment optional). */
  cancelReasonKey: string | null;
  cancelComment: string | null;
  cancelledAt: Date | null;
}

/** A photo of an answer to a question of the template. */
export type QuestionPhoto = PhotoRow & { questionKey: string };

export interface AnswerRow {
  questionKey: string;
  /** SKU of a per_product block (ADR-0027 п. 4); `null` — a single block. */
  productId: string | null;
  value: unknown;
}

/** A photo of a task result (ADR-0055 п. 3). */
export type TaskPhoto = PhotoRow & { taskId: string };

/** The result of a task in a visit (ADR-0055 п. 3): «done», the comment and the task's photos. */
export interface TaskResultRow {
  taskId: string;
  done: boolean;
  comment: string | null;
  photos: TaskPhoto[];
}

/** A result of a task with the visit that sent it (task 4.9, ADR-0057 п. 3). */
export interface VisitTaskResult extends TaskResultRow {
  visit: { id: string; userId: string; localDate: string; startedAt: Date; receivedAt: Date };
}

export interface VisitDetail extends VisitRow {
  /** Answers to questions and their photos. */
  answers: AnswerRow[];
  photos: QuestionPhoto[];
  /** Results of tasks with their photos, in the order received (task 4.9, ADR-0057 п. 4). */
  taskResults: TaskResultRow[];
  /** ADR-0027: the context as sent; `null` — none (builds of slice 1). */
  context: unknown;
}

/** Position in the list ordered by local date, start and id, all descending. */
export interface VisitCursor {
  localDate: string;
  startedAt: Date;
  id: string;
}

export interface VisitFilter {
  /** Local dates of the outlet, inclusive, `YYYY-MM-DD`. */
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
  /** Only visits of these authors: the subtree of a supervisor (task 4.5, ADR-0053 п. 1). */
  userIds?: readonly string[] | undefined;
  status?: VisitRow["status"] | undefined;
  /** `true` — only visits linked to the plan, `false` — only unplanned ones. */
  planned?: boolean | undefined;
  /** Rows after this position. */
  after?: VisitCursor | undefined;
  limit: number;
}

const photoColumns = {
  id: photo.id,
  visitId: photo.visitId,
  localDate: photo.localDate,
  questionKey: photo.questionKey,
  productId: photo.productId,
  storageKey: photo.storageKey,
  takenAt: photo.takenAt,
  latitude: photo.latitude,
  longitude: photo.longitude,
  accuracyM: photo.accuracyM,
  source: photo.source,
  uploadStatus: photo.uploadStatus,
  sizeBytes: photo.sizeBytes,
  sha256: photo.sha256,
  uploadedAt: photo.uploadedAt,
  expiresAt: photo.expiresAt,
  deletedAt: photo.deletedAt,
};

const visitColumns = {
  id: visit.id,
  userId: visit.userId,
  outletId: visit.outletId,
  configVersion: visit.configVersion,
  templateKey: visit.templateKey,
  status: visit.status,
  startedAt: visit.startedAt,
  startedLatitude: visit.startedLatitude,
  startedLongitude: visit.startedLongitude,
  startedAccuracyM: visit.startedAccuracyM,
  finishedAt: visit.finishedAt,
  finishedLatitude: visit.finishedLatitude,
  finishedLongitude: visit.finishedLongitude,
  finishedAccuracyM: visit.finishedAccuracyM,
  localDate: visit.localDate,
  deviceTime: visit.deviceTime,
  receivedAt: visit.receivedAt,
  revision: visit.revision,
  visitPlanId: visit.visitPlanId,
  durationSeconds: visit.durationSeconds,
  distanceM: visit.distanceM,
  outsideGeofence: visit.outsideGeofence,
  correctedAt: visit.correctedAt,
  cancelReasonKey: visit.cancelReasonKey,
  cancelComment: visit.cancelComment,
  cancelledAt: visit.cancelledAt,
};

export class VisitRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  /** One transaction with the project context: visit acceptance reads and writes in it. */
  transaction<T>(ctx: ProjectContext, fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.db.withContext(ctx, fn);
  }

  /**
   * The photo `photoId` of a visit by `userId` in the project of the context; `undefined` if there
   * is none. A photo row exists only for a visit the server accepted (metadata arrive with it).
   */
  async findOwnPhoto(
    ctx: ProjectContext,
    photoId: string,
    userId: string,
  ): Promise<OwnedPhoto | undefined> {
    const rows = await this.db.withContext(ctx, (tx) =>
      tx
        .select({ ...photoColumns, visitUserId: visit.userId })
        .from(photo)
        .innerJoin(
          visit,
          and(
            eq(visit.tenantId, photo.tenantId),
            eq(visit.projectId, photo.projectId),
            eq(visit.id, photo.visitId),
            eq(visit.localDate, photo.localDate),
          ),
        )
        .where(and(eq(photo.id, photoId), eq(visit.userId, userId), isNull(photo.removedAt))),
    );
    // The id of a photo is unique within a project: visit acceptance refuses a taken one.
    if (rows.length > 1) throw new Error(`photo ${photoId}: ${rows.length} rows in one project`);
    return rows[0];
  }

  /**
   * Marks a pending photo uploaded, `expires_at` = `uploadedAt` + `retentionMonths` (RFC-1 «Фото»).
   * `undefined` if the photo is no longer pending (a concurrent `complete` won).
   */
  async markUploaded(
    ctx: ProjectContext,
    target: Pick<PhotoRow, "id" | "visitId" | "localDate">,
    upload: {
      sizeBytes: number;
      sha256: string;
      uploadedAt: Date;
      retentionMonths: (tx: Transaction) => Promise<number>;
    },
  ): Promise<PhotoRow | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      const months = await upload.retentionMonths(tx);
      const [row] = await tx
        .update(photo)
        .set({
          uploadStatus: "uploaded",
          sizeBytes: upload.sizeBytes,
          sha256: upload.sha256,
          uploadedAt: upload.uploadedAt,
          expiresAt: sql`${upload.uploadedAt.toISOString()}::timestamptz + make_interval(months => ${months}::int)`,
        })
        .where(
          and(
            eq(photo.localDate, target.localDate),
            eq(photo.id, target.id),
            eq(photo.visitId, target.visitId),
            eq(photo.uploadStatus, "pending"),
          ),
        )
        .returning(photoColumns);
      // RFC-5: a photo reaches the marts when its file is in storage, independently of its visit.
      if (row) {
        await reportsOutbox.enqueue(tx, {
          kind: "photo_completed",
          photoId: row.id,
          localDate: target.localDate,
        });
      }
      return row;
    });
  }

  /**
   * What the server received from `userId` in the project of the context since `since` (task 3.13,
   * RFC-1 `GET /me/sync-status`): visits by reception, their photos (not removed ones) and the
   * newest `limit` rows of the journal of refused uploads (ADR-0040 п. 9).
   */
  syncStatus(
    ctx: ProjectContext,
    userId: string,
    since: Date,
    limit: number,
  ): Promise<SyncStatusRow> {
    return this.db.withContext(ctx, async (tx) => {
      const own = and(eq(visit.userId, userId), gte(visit.receivedAt, since));
      const [visits] = await tx
        .select({
          received: sql<number>`count(*)::int`,
          lastReceivedAt: sql<Date | null>`max(${visit.receivedAt})`.mapWith(visit.receivedAt),
          cancelled: sql<number>`(count(*) FILTER (WHERE ${visit.status} = 'cancelled'))::int`,
          corrected: sql<number>`(count(*) FILTER (WHERE ${visit.correctedAt} IS NOT NULL))::int`,
        })
        .from(visit)
        .where(own);
      const [photos] = await tx
        .select({
          uploaded: sql<number>`(count(*) FILTER (WHERE ${photo.uploadStatus} = 'uploaded'))::int`,
          missing: sql<number>`(count(*) FILTER (WHERE ${photo.uploadStatus} = 'pending'))::int`,
        })
        .from(photo)
        .innerJoin(
          visit,
          and(
            eq(visit.tenantId, photo.tenantId),
            eq(visit.projectId, photo.projectId),
            eq(visit.id, photo.visitId),
            eq(visit.localDate, photo.localDate),
          ),
        )
        .where(and(own, isNull(photo.removedAt)));
      const rejections = await tx
        .select({
          visitId: visitRejection.visitId,
          revision: visitRejection.revision,
          statusCode: visitRejection.statusCode,
          code: visitRejection.code,
          receivedAt: visitRejection.receivedAt,
        })
        .from(visitRejection)
        .where(and(eq(visitRejection.userId, userId), gte(visitRejection.receivedAt, since)))
        .orderBy(desc(visitRejection.receivedAt), desc(visitRejection.id))
        .limit(limit);
      if (!visits || !photos) throw new Error("aggregate without a row");
      return { visits, photos, rejections };
    });
  }

  /** Visits of the project, newest local date first (admin list, task 1.11). */
  listVisits(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]> {
    const conditions: (SQL | undefined)[] = [
      filter.from === undefined ? undefined : gte(visit.localDate, filter.from),
      filter.to === undefined ? undefined : lte(visit.localDate, filter.to),
      filter.userId === undefined ? undefined : eq(visit.userId, filter.userId),
      filter.userIds === undefined ? undefined : inArray(visit.userId, [...filter.userIds]),
      filter.status === undefined ? undefined : eq(visit.status, filter.status),
      filter.planned === undefined
        ? undefined
        : filter.planned
          ? sql`${visit.visitPlanId} IS NOT NULL`
          : isNull(visit.visitPlanId),
      filter.after === undefined
        ? undefined
        : sql`(${visit.localDate}, ${visit.startedAt}, ${visit.id}) < (${filter.after.localDate}::date, ${filter.after.startedAt.toISOString()}::timestamptz, ${filter.after.id}::uuid)`,
    ];
    return this.db.withContext(ctx, (tx) =>
      tx
        .select(visitColumns)
        .from(visit)
        .where(and(...conditions))
        .orderBy(desc(visit.localDate), desc(visit.startedAt), desc(visit.id))
        .limit(filter.limit),
    );
  }

  /** One visit with its answers and photos; `undefined` if the project has no such visit. */
  getVisit(ctx: ProjectContext, visitId: string): Promise<VisitDetail | undefined> {
    return this.db.withContext(ctx, async (tx) => {
      const [found] = await tx
        .select({ ...visitColumns, context: visit.context })
        .from(visit)
        .where(eq(visit.id, visitId));
      if (!found) return undefined;
      const { context, ...row } = found;
      // The partition key narrows both reads to one partition.
      const answers = await tx
        .select({
          questionKey: answer.questionKey,
          productId: answer.productId,
          // Not the `jsonb` column mapper: it parses a JSON string once more, and money "12.50"
          // (or a choice "123") would come back as a number. The driver has parsed it already.
          value: sql<unknown>`${answer.value}`,
        })
        .from(answer)
        .where(
          and(
            eq(answer.localDate, row.localDate),
            eq(answer.visitId, row.id),
            isNotNull(answer.questionKey),
          ),
        )
        .orderBy(asc(answer.createdAt), asc(answer.questionKey));
      const photos = await tx
        .select(photoColumns)
        .from(photo)
        .where(
          and(
            eq(photo.localDate, row.localDate),
            eq(photo.visitId, row.id),
            isNull(photo.removedAt),
            isNotNull(photo.questionKey),
          ),
        )
        .orderBy(asc(photo.takenAt), asc(photo.id));
      const results = await readTaskResults(tx, [{ id: row.id, localDate: row.localDate }]);
      return {
        ...row,
        answers: answers.flatMap((a) =>
          a.questionKey === null ? [] : [{ ...a, questionKey: a.questionKey }],
        ),
        photos: photos.flatMap((p) =>
          p.questionKey === null ? [] : [{ ...p, questionKey: p.questionKey }],
        ),
        taskResults: results.map(({ visitId: _, ...r }) => r),
        context,
      };
    });
  }

  /**
   * Refused uploads of the project (ADR-0040 п. 9), newest reception first, for the admin journal
   * (task 4.5, ADR-0053 п. 3); `visitAccepted` — the project has a visit with that id by the same
   * author (a refused correction, or a later upload that passed).
   */
  listRejections(ctx: ProjectContext, filter: RejectionFilter): Promise<RejectionRow[]> {
    const conditions: (SQL | undefined)[] = [
      filter.userId === undefined ? undefined : eq(visitRejection.userId, filter.userId),
      filter.userIds === undefined
        ? undefined
        : inArray(visitRejection.userId, [...filter.userIds]),
      filter.after === undefined
        ? undefined
        : sql`(${visitRejection.receivedAt}, ${visitRejection.id}) < (${filter.after.receivedAt}::timestamptz, ${filter.after.id}::uuid)`,
    ];
    return this.db.withContext(ctx, (tx) =>
      tx
        .select({
          id: visitRejection.id,
          userId: visitRejection.userId,
          visitId: visitRejection.visitId,
          outletId: visitRejection.outletId,
          revision: visitRejection.revision,
          statusCode: visitRejection.statusCode,
          code: visitRejection.code,
          // The driver has parsed the JSON already (see `getVisit`).
          details: sql<unknown>`${visitRejection.details}`,
          deviceTime: visitRejection.deviceTime,
          receivedAt: visitRejection.receivedAt,
          // Microseconds kept: a cursor through a JS Date would lose them and skip or repeat rows.
          receivedAtExact: sql<string>`to_json(${visitRejection.receivedAt}) #>> '{}'`,
          // Only a visit of the same author: a `conflict` may be a visit id taken by someone else.
          // Qualified by hand: drizzle prints bare column names here, and `user_id` of both tables would
          // read as the inner one.
          visitAccepted: sql<boolean>`EXISTS (SELECT 1 FROM visit v WHERE v.id = visit_rejection.visit_id AND v.user_id = visit_rejection.user_id)`,
        })
        .from(visitRejection)
        .where(and(...conditions))
        .orderBy(desc(visitRejection.receivedAt), desc(visitRejection.id))
        .limit(filter.limit),
    );
  }
}

/** A visit as stored, for the repeat check and a correction (RFC-1 шаги 3–4, ADR-0040 п. 3). */
export interface StoredVisit {
  /** The author: only they repeat or correct the visit. */
  userId: string;
  revision: number;
  contentHash: string;
  localDate: string;
  status: "in_progress" | "completed" | "cancelled";
  outletId: string;
  configVersion: number;
  templateKey: string;
  startedAt: Date;
  startedLatitude: number | null;
  startedLongitude: number | null;
}

/** What a correction replaces in a received visit (ADR-0040 п. 3). */
export interface VisitContent {
  revision: number;
  contentHash: string;
  /** `null` — a cancelled visit. */
  finishedAt: Date | null;
  finish: Location | null;
  durationSeconds: number | null;
  /** ADR-0027: the context as sent (ids in lower case); `null` — none. */
  context: unknown;
  /** Reception of a correction; `null` — revision 1. */
  correctedAt: Date | null;
}

export interface NewVisit extends VisitContent {
  id: string;
  tenantId: string;
  projectId: string;
  userId: string;
  outletId: string;
  configVersion: number;
  templateKey: string;
  status: "completed" | "cancelled";
  startedAt: Date;
  start: Location | null;
  localDate: string;
  deviceTime: Date;
  receivedAt: Date;
  /** ADR-0040 п. 2: set exactly for a cancelled visit. */
  cancel: { reasonKey: string; comment: string | null; cancelledAt: Date } | null;
  distanceM: number | null;
  outsideGeofence: boolean | null;
  /** ADR-0036 п. 1: the planned visit of the same user, outlet and date. */
  visitPlanId: string | null;
}

export interface Location {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
}

/** Either the question or the task of an answer or a photo (ADR-0050 п. 4, ADR-0055 п. 3). */
export type AnswerOwner =
  | { questionKey: string; taskId?: undefined }
  | { questionKey?: undefined; taskId: string };

export interface NewPhoto {
  id: string;
  /** The photo question or the task the photo is a result of. */
  owner: AnswerOwner;
  /** SKU of the answer the photo is in (ADR-0027 п. 5). */
  productId: string | null;
  storageKey: string;
  takenAt: Date;
  location: Location | null;
  source: "camera" | "gallery";
}

/**
 * The visit `visitId` of the project of the transaction, locked `FOR UPDATE` (corrections of one
 * visit go one after another, ADR-0040 п. 3); `undefined` if there is none.
 */
export async function findVisit(
  tx: Transaction,
  visitId: string,
): Promise<StoredVisit | undefined> {
  const [row] = await tx
    .select({
      userId: visit.userId,
      revision: visit.revision,
      contentHash: visit.contentHash,
      localDate: visit.localDate,
      status: visit.status,
      outletId: visit.outletId,
      configVersion: visit.configVersion,
      templateKey: visit.templateKey,
      startedAt: visit.startedAt,
      startedLatitude: visit.startedLatitude,
      startedLongitude: visit.startedLongitude,
    })
    .from(visit)
    .where(eq(visit.id, visitId))
    .for("update");
  return row;
}

/**
 * Inserts the visit; `false` if its id is taken: by a concurrent repeat (the caller reads it) or
 * by a visit of another project (invisible under RLS).
 */
export async function insertVisit(tx: Transaction, v: NewVisit): Promise<boolean> {
  const rows = await tx
    .insert(visit)
    .values({
      id: v.id,
      tenantId: v.tenantId,
      projectId: v.projectId,
      userId: v.userId,
      outletId: v.outletId,
      configVersion: v.configVersion,
      templateKey: v.templateKey,
      status: v.status,
      startedAt: v.startedAt,
      startedLatitude: v.start?.latitude ?? null,
      startedLongitude: v.start?.longitude ?? null,
      startedAccuracyM: v.start?.accuracyM ?? null,
      finishedAt: v.finishedAt,
      finishedLatitude: v.finish?.latitude ?? null,
      finishedLongitude: v.finish?.longitude ?? null,
      finishedAccuracyM: v.finish?.accuracyM ?? null,
      localDate: v.localDate,
      deviceTime: v.deviceTime,
      receivedAt: v.receivedAt,
      revision: v.revision,
      contentHash: v.contentHash,
      context: jsonOrNull(v.context),
      cancelReasonKey: v.cancel?.reasonKey ?? null,
      cancelComment: v.cancel?.comment ?? null,
      cancelledAt: v.cancel?.cancelledAt ?? null,
      durationSeconds: v.durationSeconds,
      distanceM: v.distanceM,
      outsideGeofence: v.outsideGeofence,
      visitPlanId: v.visitPlanId,
      correctedAt: v.correctedAt,
    })
    .onConflictDoNothing({ target: visit.id })
    .returning({ id: visit.id });
  return rows.length > 0;
}

const jsonOrNull = (value: unknown) =>
  value === null ? null : sql`${JSON.stringify(value)}::jsonb`;

/** ADR-0040 п. 3: the new content of a corrected visit; start, outlet and author stay. */
export async function updateContent(
  tx: Transaction,
  target: { id: string; localDate: string },
  c: VisitContent,
): Promise<void> {
  await tx
    .update(visit)
    .set({
      revision: c.revision,
      contentHash: c.contentHash,
      finishedAt: c.finishedAt,
      finishedLatitude: c.finish?.latitude ?? null,
      finishedLongitude: c.finish?.longitude ?? null,
      finishedAccuracyM: c.finish?.accuracyM ?? null,
      durationSeconds: c.durationSeconds,
      context: jsonOrNull(c.context),
      correctedAt: c.correctedAt,
      updatedAt: sql`now()`,
    })
    .where(and(eq(visit.id, target.id), eq(visit.localDate, target.localDate)));
}

/** ADR-0040 п. 3: a correction replaces all answers of the visit. */
export async function deleteAnswers(
  tx: Transaction,
  target: { id: string; localDate: string },
): Promise<void> {
  await tx
    .delete(answer)
    .where(and(eq(answer.localDate, target.localDate), eq(answer.visitId, target.id)));
}

/** Ids of all photos of the visit, removed ones included. */
export async function visitPhotoIds(
  tx: Transaction,
  target: { id: string; localDate: string },
): Promise<string[]> {
  const rows = await tx
    .select({ id: photo.id })
    .from(photo)
    .where(and(eq(photo.localDate, target.localDate), eq(photo.visitId, target.id)));
  return rows.map((r) => r.id);
}

/** A photo kept by a correction: its answer may have changed, a removal mark is lifted. */
export async function keepPhoto(
  tx: Transaction,
  target: { id: string; localDate: string },
  p: { id: string; owner: AnswerOwner; productId: string | null },
): Promise<void> {
  await tx
    .update(photo)
    .set({
      questionKey: p.owner.questionKey ?? null,
      taskId: p.owner.taskId ?? null,
      productId: p.productId,
      removedAt: null,
    })
    .where(
      and(eq(photo.localDate, target.localDate), eq(photo.visitId, target.id), eq(photo.id, p.id)),
    );
}

/** ADR-0040 п. 3: photos of the visit not in its latest revision are marked removed. */
export async function removePhotosExcept(
  tx: Transaction,
  target: { id: string; localDate: string },
  keep: readonly string[],
  at: Date,
): Promise<void> {
  await tx
    .update(photo)
    .set({ removedAt: at })
    .where(
      and(
        eq(photo.localDate, target.localDate),
        eq(photo.visitId, target.id),
        isNull(photo.removedAt),
        keep.length > 0 ? notInArray(photo.id, [...keep]) : undefined,
      ),
    );
}

/**
 * ADR-0040 п. 3: the end of the edit window of a visit — the local midnight after `localDate` in
 * `timezone` plus `hours`.
 */
export async function editWindowEnd(
  tx: Transaction,
  localDate: string,
  timezone: string,
  hours: number,
): Promise<Date> {
  const rows = await tx.execute<{ end: string }>(
    sql`SELECT ((${localDate}::date + 1)::timestamp + make_interval(hours => ${hours}::int)) AT TIME ZONE ${timezone} AS "end"`,
  );
  const end = rows.rows[0]?.end;
  if (end === undefined) throw new Error("edit window end: no row");
  return new Date(end);
}

/** `syncStatus`: counts of the user's visits and photos, and the refusals (task 3.13). */
export interface SyncStatusRow {
  visits: { received: number; lastReceivedAt: Date | null; cancelled: number; corrected: number };
  photos: { uploaded: number; missing: number };
  rejections: {
    visitId: string;
    revision: number | null;
    statusCode: number;
    code: string;
    receivedAt: Date;
  }[];
}

/** Position in the journal ordered by reception and id, both descending. */
export interface RejectionCursor {
  /** `received_at` as Postgres prints it in JSON, with microseconds. */
  receivedAt: string;
  id: string;
}

export interface RejectionFilter {
  userId?: string | undefined;
  /** Only refusals of these users: the subtree of a supervisor (ADR-0053 п. 3). */
  userIds?: readonly string[] | undefined;
  after?: RejectionCursor | undefined;
  limit: number;
}

/** A refused upload as the admin journal reads it (task 4.5). */
export interface RejectionRow {
  id: string;
  userId: string;
  visitId: string;
  outletId: string | null;
  revision: number | null;
  statusCode: number;
  code: string;
  details: unknown;
  deviceTime: Date | null;
  receivedAt: Date;
  receivedAtExact: string;
  visitAccepted: boolean;
}

/** A row of the journal of refused uploads (ADR-0040 п. 9). */
export interface Rejection {
  tenantId: string;
  projectId: string;
  userId: string;
  visitId: string;
  outletId: string | null;
  revision: number | null;
  statusCode: 400 | 409 | 422;
  code: string;
  details: unknown;
  deviceTime: Date | null;
  receivedAt: Date;
}

export async function insertRejection(tx: Transaction, r: Rejection): Promise<void> {
  await tx.insert(visitRejection).values({
    tenantId: r.tenantId,
    projectId: r.projectId,
    userId: r.userId,
    visitId: r.visitId,
    outletId: r.outletId,
    revision: r.revision,
    statusCode: r.statusCode,
    code: r.code,
    details: r.details === undefined ? null : jsonOrNull(r.details),
    deviceTime: r.deviceTime,
    receivedAt: r.receivedAt,
  });
}

/** Answers and photo metadata of a new visit (same project and partition key as the visit). */
export async function insertContent(
  tx: Transaction,
  v: Pick<NewVisit, "id" | "tenantId" | "projectId" | "localDate">,
  answers: readonly { owner: AnswerOwner; productId: string | null; value: unknown }[],
  photos: readonly NewPhoto[],
): Promise<void> {
  const owner = {
    tenantId: v.tenantId,
    projectId: v.projectId,
    visitId: v.id,
    localDate: v.localDate,
  };
  if (answers.length > 0) {
    await tx.insert(answer).values(
      answers.map((a) => ({
        ...owner,
        questionKey: a.owner.questionKey ?? null,
        taskId: a.owner.taskId ?? null,
        productId: a.productId,
        // JSON null is a value too (`jsonb 'null'`), not SQL NULL.
        value: sql`${JSON.stringify(a.value ?? null)}::jsonb`,
      })),
    );
  }
  if (photos.length > 0) {
    await tx.insert(photo).values(
      photos.map((p) => ({
        ...owner,
        id: p.id,
        questionKey: p.owner.questionKey ?? null,
        taskId: p.owner.taskId ?? null,
        productId: p.productId,
        storageKey: p.storageKey,
        takenAt: p.takenAt,
        latitude: p.location?.latitude ?? null,
        longitude: p.location?.longitude ?? null,
        accuracyM: p.location?.accuracyM ?? null,
        source: p.source,
      })),
    );
  }
}

/**
 * Ids among `ids` already used by photos of the project of the transaction. Not a lock: two
 * concurrent visits of the project with the same photo id on different local dates both pass
 * (the key of `photo` is `(local_date, id)`). Accepted risk: photo ids are UUID v4 made by the
 * device, a collision is a client bug, not a race the server has to win.
 */
export async function takenPhotoIds(
  tx: Transaction,
  ids: readonly string[],
  exceptVisitId?: string,
): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: photo.id })
    .from(photo)
    .where(
      and(
        inArray(photo.id, [...ids]),
        exceptVisitId === undefined ? undefined : sql`${photo.visitId} <> ${exceptVisitId}`,
      ),
    );
  return rows.map((r) => r.id);
}

/** Photos of the visit the server has not received yet (RFC-1 шаг 5), removed ones aside. */
export async function pendingPhotoIds(
  tx: Transaction,
  visitId: string,
  localDate: string,
): Promise<string[]> {
  const rows = await tx
    .select({ id: photo.id })
    .from(photo)
    .where(
      and(
        eq(photo.localDate, localDate),
        eq(photo.visitId, visitId),
        eq(photo.uploadStatus, "pending"),
        isNull(photo.removedAt),
      ),
    )
    .orderBy(asc(photo.takenAt), asc(photo.id));
  return rows.map((r) => r.id);
}

/** Tasks the stored results of the visit mark done (ADR-0055 п. 5), before they are replaced. */
export async function doneTaskIds(
  tx: Transaction,
  target: { id: string; localDate: string },
): Promise<string[]> {
  const rows = await tx
    .select({ taskId: answer.taskId })
    .from(answer)
    .where(
      and(
        eq(answer.localDate, target.localDate),
        eq(answer.visitId, target.id),
        isNotNull(answer.taskId),
        sql`${answer.value} ->> 'done' = 'true'`,
      ),
    );
  return rows.flatMap((r) => (r.taskId === null ? [] : [r.taskId]));
}

/**
 * ADR-0055 п. 5: completed visits other than `exceptVisitId` with a done result of each of
 * `taskIds`; the start is moved by the clock skew of the first receipt.
 */
export async function doneResultVisits(
  tx: Transaction,
  taskIds: readonly string[],
  exceptVisitId: string,
): Promise<{ taskId: string; id: string; localDate: string; startedAt: Date; receivedAt: Date }[]> {
  if (taskIds.length === 0) return [];
  const rows = await tx
    .select({
      taskId: answer.taskId,
      id: visit.id,
      localDate: visit.localDate,
      startedAt: visit.startedAt,
      deviceTime: visit.deviceTime,
      receivedAt: visit.receivedAt,
    })
    .from(answer)
    .innerJoin(visit, and(eq(visit.localDate, answer.localDate), eq(visit.id, answer.visitId)))
    .where(
      and(
        inArray(answer.taskId, [...taskIds]),
        sql`${answer.value} ->> 'done' = 'true'`,
        sql`${visit.id} <> ${exceptVisitId}`,
        eq(visit.status, "completed"),
      ),
    );
  return rows.flatMap((r) =>
    r.taskId === null
      ? []
      : [
          {
            taskId: r.taskId,
            id: r.id,
            localDate: r.localDate,
            startedAt: new Date(
              r.startedAt.getTime() + (r.receivedAt.getTime() - r.deviceTime.getTime()),
            ),
            receivedAt: r.receivedAt,
          },
        ],
  );
}

/** `answer.value` of a task result (ADR-0055 п. 3) as the acceptance wrote it. */
function resultValue(value: unknown): { done: boolean; comment: string | null } {
  const v = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  return { done: v.done === true, comment: typeof v.comment === "string" ? v.comment : null };
}

/**
 * Task results of the given visits with their photos, in the order the answers were written; with
 * `taskId` — only that task's.
 */
async function readTaskResults(
  tx: Transaction,
  visits: readonly { id: string; localDate: string }[],
  taskId?: string,
): Promise<(TaskResultRow & { visitId: string })[]> {
  if (visits.length === 0) return [];
  const dates = [...new Set(visits.map((v) => v.localDate))];
  const ids = visits.map((v) => v.id);
  const answers = await tx
    .select({
      visitId: answer.visitId,
      taskId: answer.taskId,
      // The driver has parsed the JSON already (see `getVisit`).
      value: sql<unknown>`${answer.value}`,
    })
    .from(answer)
    .where(
      and(
        inArray(answer.localDate, dates),
        inArray(answer.visitId, ids),
        taskId === undefined ? isNotNull(answer.taskId) : eq(answer.taskId, taskId),
      ),
    )
    .orderBy(asc(answer.createdAt), asc(answer.taskId));
  if (answers.length === 0) return [];
  const photos = await tx
    .select({ ...photoColumns, taskId: photo.taskId })
    .from(photo)
    .where(
      and(
        inArray(photo.localDate, dates),
        inArray(photo.visitId, ids),
        isNull(photo.removedAt),
        taskId === undefined ? isNotNull(photo.taskId) : eq(photo.taskId, taskId),
      ),
    )
    .orderBy(asc(photo.takenAt), asc(photo.id));
  return answers.flatMap((a) =>
    a.taskId === null
      ? []
      : [
          {
            visitId: a.visitId,
            taskId: a.taskId,
            ...resultValue(a.value),
            photos: photos.flatMap(({ taskId, ...p }) =>
              taskId !== null && p.visitId === a.visitId && taskId === a.taskId
                ? [{ ...p, taskId }]
                : [],
            ),
          },
        ],
  );
}

/**
 * Every accepted visit with a result of the task (task 4.9, ADR-0057 п. 3), first received first.
 * Inside the caller's transaction with the project context.
 */
export async function taskResultsOf(tx: Transaction, taskId: string): Promise<VisitTaskResult[]> {
  const visits = await tx
    .select({
      id: visit.id,
      userId: visit.userId,
      localDate: visit.localDate,
      startedAt: visit.startedAt,
      receivedAt: visit.receivedAt,
    })
    .from(answer)
    .innerJoin(visit, and(eq(visit.localDate, answer.localDate), eq(visit.id, answer.visitId)))
    .where(eq(answer.taskId, taskId))
    .orderBy(asc(visit.receivedAt), asc(visit.id));
  const results = await readTaskResults(tx, visits, taskId);
  return visits.flatMap((v) => {
    const r = results.find((x) => x.visitId === v.id);
    if (!r) return [];
    const { visitId: _, ...result } = r;
    return [{ ...result, visit: v }];
  });
}
