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
  lte,
  photo,
  type SessionContext,
  type SQL,
  sql,
  type Transaction,
  visit,
} from "@sfa/db";

/** Context of a project: both ids are required by the RLS policies of these tables. */
export type ProjectContext = SessionContext & { tenantId: string; projectId: string };

export interface PhotoRow {
  id: string;
  visitId: string;
  /** Partition key, `YYYY-MM-DD`. */
  localDate: string;
  questionKey: string;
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
}

export interface AnswerRow {
  questionKey: string;
  value: unknown;
}

export interface VisitDetail extends VisitRow {
  answers: AnswerRow[];
  photos: PhotoRow[];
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
  /** Rows after this position. */
  after?: VisitCursor | undefined;
  limit: number;
}

const photoColumns = {
  id: photo.id,
  visitId: photo.visitId,
  localDate: photo.localDate,
  questionKey: photo.questionKey,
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
};

const visitColumns = {
  id: visit.id,
  userId: visit.userId,
  outletId: visit.outletId,
  configVersion: visit.configVersion,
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
};

export class VisitRepository {
  private readonly db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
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
        .where(and(eq(photo.id, photoId), eq(visit.userId, userId))),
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
      return row;
    });
  }

  /** Visits of the project, newest local date first (admin list, task 1.11). */
  listVisits(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]> {
    const conditions: (SQL | undefined)[] = [
      filter.from === undefined ? undefined : gte(visit.localDate, filter.from),
      filter.to === undefined ? undefined : lte(visit.localDate, filter.to),
      filter.userId === undefined ? undefined : eq(visit.userId, filter.userId),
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
      const [row] = await tx.select(visitColumns).from(visit).where(eq(visit.id, visitId));
      if (!row) return undefined;
      // The partition key narrows both reads to one partition.
      const answers = await tx
        .select({ questionKey: answer.questionKey, value: answer.value })
        .from(answer)
        .where(and(eq(answer.localDate, row.localDate), eq(answer.visitId, row.id)))
        .orderBy(asc(answer.createdAt), asc(answer.questionKey));
      const photos = await tx
        .select(photoColumns)
        .from(photo)
        .where(and(eq(photo.localDate, row.localDate), eq(photo.visitId, row.id)))
        .orderBy(asc(photo.takenAt), asc(photo.id));
      return { ...row, answers, photos };
    });
  }
}
