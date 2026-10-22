// `visit_task` under the sfa_app pool, inside the caller's transaction with the project context:
// RLS hides other projects' rows (ADR-0050 п. 6). Writers take `lockChangeSeq` first (ADR-0019 п. 1).
import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  type SQL,
  sql,
  type Transaction,
  visitTask,
} from "@sfa/db";
import { reportsOutbox } from "../reports/index.ts";

export type StoredStatus = "open" | "done" | "cancelled";

/** A task as stored, with the end of its due date in the project's time zone. */
export interface TaskRow {
  id: string;
  authorId: string;
  assigneeId: string;
  outletId: string;
  /** `YYYY-MM-DD`, the last day of the task in the project's time zone. */
  dueDate: string;
  /** Start of the day after `dueDate` in the project's time zone (ADR-0054 п. 4). */
  expiresAt: Date;
  description: string;
  photoRequired: boolean;
  status: StoredStatus;
  doneAt: Date | null;
  doneVisitId: string | null;
  cancelledAt: Date | null;
  examplePhotoId: string | null;
  examplePhotoStorageKey: string | null;
  examplePhotoSizeBytes: number | null;
  examplePhotoSha256: string | null;
  examplePhotoUploadedAt: Date | null;
  /** Upload time + the project's retention, moved when it changes (ADR-0086). */
  examplePhotoExpiresAt: Date | null;
  /** The worker deleted the file by retention (ADR-0086): no link any more. */
  examplePhotoDeletedAt: Date | null;
  contentHash: string | null;
  createdAt: Date;
  changeSeq: number;
}

/** End of the due date: `(due_date + 1)` at midnight in `timezone`. */
const expiresAtSql = (timezone: string) =>
  sql`((${visitTask.dueDate} + 1)::timestamp AT TIME ZONE ${timezone})`;

const expiresAt = (timezone: string) =>
  sql<Date>`to_char(${expiresAtSql(timezone)} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`.mapWith(
    (v: string) => new Date(v),
  );

const columns = (timezone: string) => ({
  id: visitTask.id,
  authorId: visitTask.authorId,
  assigneeId: visitTask.assigneeId,
  outletId: visitTask.outletId,
  dueDate: visitTask.dueDate,
  expiresAt: expiresAt(timezone),
  description: visitTask.description,
  photoRequired: visitTask.photoRequired,
  status: visitTask.status,
  doneAt: visitTask.doneAt,
  doneVisitId: visitTask.doneVisitId,
  cancelledAt: visitTask.cancelledAt,
  examplePhotoId: visitTask.examplePhotoId,
  examplePhotoStorageKey: visitTask.examplePhotoStorageKey,
  examplePhotoSizeBytes: visitTask.examplePhotoSizeBytes,
  examplePhotoSha256: visitTask.examplePhotoSha256,
  examplePhotoUploadedAt: visitTask.examplePhotoUploadedAt,
  examplePhotoExpiresAt: visitTask.examplePhotoExpiresAt,
  examplePhotoDeletedAt: visitTask.examplePhotoDeletedAt,
  contentHash: visitTask.contentHash,
  createdAt: visitTask.createdAt,
  changeSeq: visitTask.changeSeq,
});

/** The task of the project; with `lock`, its row stays locked until the end of `tx`. */
export async function findTask(
  tx: Transaction,
  id: string,
  timezone: string,
  options: { lock?: boolean } = {},
): Promise<TaskRow | undefined> {
  const query = tx.select(columns(timezone)).from(visitTask).where(eq(visitTask.id, id));
  const [row] = options.lock ? await query.for("update") : await query;
  return row;
}

export interface NewTask {
  id: string;
  tenantId: string;
  projectId: string;
  authorId: string;
  assigneeId: string;
  outletId: string;
  dueDate: string;
  description: string;
  photoRequired: boolean;
  contentHash: string | null;
  examplePhoto:
    | {
        id: string;
        storageKey: string;
        /** Known when the server stored the file itself (admin app). */
        uploaded?: { sizeBytes: number; sha256: string; at: Date; expiresAt: Date } | undefined;
      }
    | undefined;
}

/**
 * Inserts the task; `false` — the id is taken (in this project or, invisible under RLS, in
 * another one): nothing is written.
 */
export async function insertTask(tx: Transaction, task: NewTask): Promise<boolean> {
  const photo = task.examplePhoto;
  const rows = await tx
    .insert(visitTask)
    .values({
      id: task.id,
      tenantId: task.tenantId,
      projectId: task.projectId,
      authorId: task.authorId,
      assigneeId: task.assigneeId,
      outletId: task.outletId,
      dueDate: task.dueDate,
      description: task.description,
      photoRequired: task.photoRequired,
      contentHash: task.contentHash,
      examplePhotoId: photo?.id ?? null,
      examplePhotoStorageKey: photo?.storageKey ?? null,
      examplePhotoSizeBytes: photo?.uploaded?.sizeBytes ?? null,
      examplePhotoSha256: photo?.uploaded?.sha256 ?? null,
      examplePhotoUploadedAt: photo?.uploaded?.at ?? null,
      examplePhotoExpiresAt: photo?.uploaded?.expiresAt ?? null,
    })
    .onConflictDoNothing({ target: visitTask.id })
    .returning({ id: visitTask.id });
  await reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: rows.map((r) => r.id) });
  return rows.length > 0;
}

/** A change of a task: a field left out keeps its value. */
export interface TaskUpdate {
  description?: string | undefined;
  dueDate?: string | undefined;
  cancelledAt?: Date | undefined;
}

export async function updateTask(tx: Transaction, id: string, change: TaskUpdate): Promise<void> {
  await tx
    .update(visitTask)
    .set({
      ...(change.description === undefined ? {} : { description: change.description }),
      ...(change.dueDate === undefined ? {} : { dueDate: change.dueDate }),
      ...(change.cancelledAt === undefined
        ? {}
        : { status: "cancelled" as const, cancelledAt: change.cancelledAt }),
      updatedAt: sql`now()`,
    })
    .where(eq(visitTask.id, id));
  await reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: [id] });
}

/**
 * Marks the example photo uploaded; `false` — it already was (a concurrent `complete` won).
 * `expiresAt`: the upload time plus the photo retention of the project (ADR-0086).
 */
export async function markExampleUploaded(
  tx: Transaction,
  id: string,
  file: { sizeBytes: number; sha256: string; at: Date; expiresAt: Date },
): Promise<boolean> {
  const rows = await tx
    .update(visitTask)
    .set({
      examplePhotoSizeBytes: file.sizeBytes,
      examplePhotoSha256: file.sha256,
      examplePhotoUploadedAt: file.at,
      examplePhotoExpiresAt: file.expiresAt,
      updatedAt: sql`now()`,
    })
    .where(and(eq(visitTask.id, id), isNull(visitTask.examplePhotoUploadedAt)))
    .returning({ id: visitTask.id });
  return rows.length > 0;
}

/** See `VisitTasks.moveExampleExpiry` (ADR-0086): the tasks of the transaction's project. */
export async function moveExampleExpiry(
  tx: Transaction,
  months: number,
  earliest: Date,
): Promise<void> {
  await tx
    .update(visitTask)
    .set({
      examplePhotoExpiresAt: sql`GREATEST(
        ${visitTask.examplePhotoUploadedAt} + make_interval(months => ${months}::int),
        LEAST(${visitTask.examplePhotoExpiresAt}, ${earliest.toISOString()}::timestamptz))`,
    })
    .where(
      and(
        eq(visitTask.projectId, sql`sfa_current_project_id()`),
        isNotNull(visitTask.examplePhotoExpiresAt),
        isNull(visitTask.examplePhotoDeletedAt),
      ),
    );
}

/** `at` plus `months` by the calendar rules of Postgres, as `expires_at` of a visit photo. */
export async function plusMonths(tx: Transaction, at: Date, months: number): Promise<Date> {
  const { rows } = await tx.execute<{ t: string }>(
    sql`SELECT to_char((${at.toISOString()}::timestamptz + make_interval(months => ${months}))
                 AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS t`,
  );
  const [row] = rows;
  if (!row) throw new Error("no result of the date arithmetic");
  return new Date(row.t);
}

/** Effective status filter of the admin list (ADR-0054 п. 4). */
export type StatusFilter = StoredStatus | "expired";

export interface TaskFilter {
  status?: StatusFilter | undefined;
  assigneeId?: string | undefined;
  outletId?: string | undefined;
  dueFrom?: string | undefined;
  dueTo?: string | undefined;
  /** A supervisor: only tasks they set or of these assignees. `undefined` — every task. */
  visibleTo?: { userId: string; assignees: readonly string[] } | undefined;
  /** After this task of the order «due date, id» descending. */
  after?: { dueDate: string; id: string } | undefined;
  limit: number;
}

/** Tasks of the project, latest due date first. */
export function listTasks(
  tx: Transaction,
  timezone: string,
  now: Date,
  filter: TaskFilter,
): Promise<TaskRow[]> {
  const ended = sql`${expiresAtSql(timezone)} <= ${now.toISOString()}::timestamptz`;
  const status: SQL | undefined =
    filter.status === "expired"
      ? and(eq(visitTask.status, "open"), ended)
      : filter.status === "open"
        ? and(eq(visitTask.status, "open"), sql`NOT (${ended})`)
        : filter.status
          ? eq(visitTask.status, filter.status)
          : undefined;
  const visible = filter.visibleTo
    ? filter.visibleTo.assignees.length === 0
      ? eq(visitTask.authorId, filter.visibleTo.userId)
      : or(
          eq(visitTask.authorId, filter.visibleTo.userId),
          inArray(visitTask.assigneeId, [...filter.visibleTo.assignees]),
        )
    : undefined;
  const after = filter.after
    ? sql`(${visitTask.dueDate}, ${visitTask.id}) < (${filter.after.dueDate}::date, ${filter.after.id}::uuid)`
    : undefined;
  return tx
    .select(columns(timezone))
    .from(visitTask)
    .where(
      and(
        status,
        filter.assigneeId ? eq(visitTask.assigneeId, filter.assigneeId) : undefined,
        filter.outletId ? eq(visitTask.outletId, filter.outletId) : undefined,
        filter.dueFrom ? gte(visitTask.dueDate, filter.dueFrom) : undefined,
        filter.dueTo ? lte(visitTask.dueDate, filter.dueTo) : undefined,
        visible,
        after,
      ),
    )
    .orderBy(desc(visitTask.dueDate), desc(visitTask.id))
    .limit(filter.limit);
}

/**
 * Stream `tasks` (ADR-0054 п. 6, ADR-0056 п. 4): up to `limit` tasks of an assignee among
 * `assigneeIds` or set by `authorId`, due on `from` or later, with `change_seq` above `afterSeq`,
 * in `change_seq` order, any status.
 */
export function syncTaskPage(
  tx: Transaction,
  assigneeIds: readonly string[],
  authorId: string,
  from: string,
  timezone: string,
  afterSeq: number,
  limit: number,
): Promise<TaskRow[]> {
  return tx
    .select(columns(timezone))
    .from(visitTask)
    .where(
      and(
        or(inArray(visitTask.assigneeId, [...assigneeIds]), eq(visitTask.authorId, authorId)),
        gte(visitTask.dueDate, from),
        gt(visitTask.changeSeq, afterSeq),
      ),
    )
    .orderBy(asc(visitTask.changeSeq))
    .limit(limit);
}

/** A task as the visit acceptance checks a result against it (ADR-0055 п. 2). */
export interface VisitTaskRow {
  id: string;
  assigneeId: string;
  outletId: string;
  photoRequired: boolean;
}

/** Tasks of the project among `ids`; a task of another project is hidden by RLS. */
export function findForVisit(tx: Transaction, ids: readonly string[]): Promise<VisitTaskRow[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return tx
    .select({
      id: visitTask.id,
      assigneeId: visitTask.assigneeId,
      outletId: visitTask.outletId,
      photoRequired: visitTask.photoRequired,
    })
    .from(visitTask)
    .where(inArray(visitTask.id, [...ids]));
}

/** What the admin card of a visit shows of a task of its results (task 4.9, ADR-0057 п. 4). */
export interface TaskSummary {
  id: string;
  description: string;
  dueDate: string;
  photoRequired: boolean;
}

/** Tasks of the project among `ids`. */
export function describeTasks(tx: Transaction, ids: readonly string[]): Promise<TaskSummary[]> {
  if (ids.length === 0) return Promise.resolve([]);
  return tx
    .select({
      id: visitTask.id,
      description: visitTask.description,
      dueDate: visitTask.dueDate,
      photoRequired: visitTask.photoRequired,
    })
    .from(visitTask)
    .where(inArray(visitTask.id, [...ids]));
}

/** The visit that closes a task, and when it started by the server clock (ADR-0055 п. 4). */
export interface ClosingVisit {
  id: string;
  localDate: string;
  startedAt: Date;
  /** When the server received it: `done_at` of the task. */
  receivedAt: Date;
}

/**
 * ADR-0055 п. 4: closes the task by `visit` if it is open and the visit started before the end of
 * its due date in `timezone`; `false` — the task stays as it was. The status is in the condition,
 * so a concurrent close of the same task waits for the row and then changes nothing.
 */
export async function closeByVisit(
  tx: Transaction,
  id: string,
  visit: ClosingVisit,
  timezone: string,
): Promise<boolean> {
  const rows = await tx
    .update(visitTask)
    .set({
      status: "done",
      doneAt: visit.receivedAt,
      doneVisitId: visit.id,
      doneVisitLocalDate: visit.localDate,
      updatedAt: sql`now()`,
    })
    .where(
      and(
        eq(visitTask.id, id),
        eq(visitTask.status, "open"),
        sql`${expiresAtSql(timezone)} > ${visit.startedAt.toISOString()}::timestamptz`,
      ),
    )
    .returning({ id: visitTask.id });
  await reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: rows.map((r) => r.id) });
  return rows.length > 0;
}

/**
 * ADR-0055 п. 5: the task closed by visit `visitId` is no longer done by it. It moves to the
 * earliest received of `others` (visits with a done result) that started before the end of its due
 * date, or opens again. A task closed by another visit, or not closed, stays as it was.
 */
export async function releaseByVisit(
  tx: Transaction,
  id: string,
  visitId: string,
  others: readonly ClosingVisit[],
  timezone: string,
): Promise<"moved" | "reopened" | "unchanged"> {
  const [task] = await tx
    .select({ expiresAt: expiresAt(timezone) })
    .from(visitTask)
    .where(
      and(eq(visitTask.id, id), eq(visitTask.status, "done"), eq(visitTask.doneVisitId, visitId)),
    )
    .for("update");
  if (!task) return "unchanged";
  const next = others
    .filter((v) => v.id !== visitId && v.startedAt.getTime() < task.expiresAt.getTime())
    .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1))[0];
  await tx
    .update(visitTask)
    .set({
      ...(next
        ? { doneAt: next.receivedAt, doneVisitId: next.id, doneVisitLocalDate: next.localDate }
        : { status: "open" as const, doneAt: null, doneVisitId: null, doneVisitLocalDate: null }),
      updatedAt: sql`now()`,
    })
    .where(eq(visitTask.id, id));
  await reportsOutbox.enqueue(tx, { kind: "task_changed", taskIds: [id] });
  return next ? "moved" : "reopened";
}
