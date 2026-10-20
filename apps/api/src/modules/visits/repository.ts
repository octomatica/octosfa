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
}

export interface AnswerRow {
  questionKey: string;
  /** SKU of a per_product block (ADR-0027 п. 4); `null` — a single block. */
  productId: string | null;
  value: unknown;
}

export interface VisitDetail extends VisitRow {
  answers: AnswerRow[];
  photos: PhotoRow[];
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
        .where(and(eq(answer.localDate, row.localDate), eq(answer.visitId, row.id)))
        .orderBy(asc(answer.createdAt), asc(answer.questionKey));
      const photos = await tx
        .select(photoColumns)
        .from(photo)
        .where(and(eq(photo.localDate, row.localDate), eq(photo.visitId, row.id)))
        .orderBy(asc(photo.takenAt), asc(photo.id));
      return { ...row, answers, photos, context };
    });
  }
}

/** A visit as stored, for the repeat check (RFC-1 шаг 3). */
export interface StoredVisit {
  revision: number;
  contentHash: string;
  localDate: string;
}

export interface NewVisit {
  id: string;
  tenantId: string;
  projectId: string;
  userId: string;
  outletId: string;
  configVersion: number;
  templateKey: string;
  startedAt: Date;
  start: Location | null;
  finishedAt: Date;
  finish: Location | null;
  localDate: string;
  deviceTime: Date;
  receivedAt: Date;
  revision: number;
  contentHash: string;
  /** ADR-0027: the context as sent (ids in lower case); `null` — none. */
  context: unknown;
}

export interface Location {
  latitude: number;
  longitude: number;
  accuracyM: number | null;
}

export interface NewPhoto {
  id: string;
  questionKey: string;
  /** SKU of the answer the photo is in (ADR-0027 п. 5). */
  productId: string | null;
  storageKey: string;
  takenAt: Date;
  location: Location | null;
  source: "camera" | "gallery";
}

/** The visit `visitId` of the project of the transaction; `undefined` if there is none. */
export async function findVisit(
  tx: Transaction,
  visitId: string,
): Promise<StoredVisit | undefined> {
  const [row] = await tx
    .select({
      revision: visit.revision,
      contentHash: visit.contentHash,
      localDate: visit.localDate,
    })
    .from(visit)
    .where(eq(visit.id, visitId));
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
      status: "completed",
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
      context: v.context === null ? null : sql`${JSON.stringify(v.context)}::jsonb`,
    })
    .onConflictDoNothing({ target: visit.id })
    .returning({ id: visit.id });
  return rows.length > 0;
}

/** Answers and photo metadata of a new visit (same project and partition key as the visit). */
export async function insertContent(
  tx: Transaction,
  v: Pick<NewVisit, "id" | "tenantId" | "projectId" | "localDate">,
  answers: readonly { questionKey: string; productId: string | null; value: unknown }[],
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
        questionKey: a.questionKey,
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
        questionKey: p.questionKey,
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
export async function takenPhotoIds(tx: Transaction, ids: readonly string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await tx
    .select({ id: photo.id })
    .from(photo)
    .where(inArray(photo.id, [...ids]));
  return rows.map((r) => r.id);
}

/** Photos of the visit the server has not received yet (RFC-1 шаг 5). */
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
      ),
    )
    .orderBy(asc(photo.takenAt), asc(photo.id));
  return rows.map((r) => r.id);
}
