// Supervisor tasks (task 4.6, RFC-0 «Исполнение», RFC-1 «Синхронизация вверх», ADR-0054): setting
// a task from the phone (`PUT`, idempotent) and from the admin app (several outlets at once),
// change and cancellation, the admin list and card, the example photo. Results are plain values;
// routes.ts and admin-routes.ts turn them into HTTP responses.
import { createHash, randomUUID } from "node:crypto";
import { type AppDatabase, lockChangeSeq, type Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { messages } from "../../i18n/index.ts";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type { OutletSummary, TaskOutlet, TaskOutlets, VisitOutlets } from "../catalog/index.ts";
import type {
  AdminProjectScope,
  OrgMember,
  OrgStructure,
  ProjectSettings,
} from "../projects/index.ts";
import { pushOutbox } from "../push/index.ts";
import {
  type DownloadUrl,
  PHOTO_MAX_BYTES,
  type PhotoStorage,
  type TaskPhoto,
  type TaskResults,
  type UploadUrl,
  type VisitTaskResult,
} from "../visits/index.ts";
import {
  findTask,
  insertTask,
  listTasks,
  markExampleUploaded,
  plusMonths,
  type StatusFilter,
  type TaskRow,
  updateTask,
} from "./repository.ts";

/** Effective status (ADR-0054 п. 4): `expired` — `open` after the end of its due date. */
export type TaskStatus = StatusFilter;

/** Machine codes of a refused `PUT`/`PATCH` (`TaskRejected`, ADR-0054 п. 7). */
export const TASK_REJECTION_CODES = [
  "conflict",
  "task_closed",
  "invalid_assignee",
  "invalid_outlet",
] as const;

export type TaskRejectionCode = (typeof TASK_REJECTION_CODES)[number];

export type Failure =
  | TaskRejectionCode
  /** Not the user's project, or a role that may not do it (field worker, observer, out of subtree). */
  | "forbidden"
  /** The project or the task is not visible to the user. */
  | "not_found"
  /** A request field is wrong in a way the schema cannot tell (admin app): `field` names it. */
  | "invalid"
  | "invalid_cursor"
  /** Photo: no such example photo of the user's task. */
  | "photo_not_found"
  | "not_uploaded"
  | "size_mismatch"
  | "photo_conflict"
  | "too_large"
  | "storage_unavailable";

export interface Refusal {
  ok: false;
  reason: Failure;
  field?: string | undefined;
  message?: string | undefined;
}

export type Result<T> = { ok: true; value: T } | Refusal;

const fail = (reason: Failure, field?: string, message?: string) =>
  ({ ok: false, reason, field, message }) as const;

/** Roles a task can be set to (ADR-0050 п. 3): they use the mobile app. */
const ASSIGNEE_ROLES: readonly string[] = ["field_worker", "supervisor"];

/** A task as both apps read it. */
export interface TaskView extends TaskRow {
  effectiveStatus: TaskStatus;
}

/** What the admin list and card add: names of the people and the outlet. */
export interface AdminTask extends TaskView {
  assignee: { id: string; name: string | null };
  /** `name: null` — not a member of the project (Platform admin, removed member). */
  author: { id: string; name: string | null };
  outlet: OutletSummary;
}

export interface AdminTaskCard extends AdminTask {
  /** Presigned GET of the uploaded example photo; `undefined` — none, or no storage. */
  examplePhotoLink: DownloadUrl | undefined;
  /** Every visit with a result of the task, first received first (ADR-0057 п. 3). */
  results: AdminTaskResult[];
  /** The user may change or cancel it by right (ADR-0054 п. 1), whatever its status. */
  canChange: boolean;
}

/** A result of a task as its card shows it: the visit, who sent it, the photos with their links. */
export interface AdminTaskResult extends Omit<VisitTaskResult, "photos"> {
  author: { id: string; name: string | null };
  photos: (TaskPhoto & { link: DownloadUrl | undefined })[];
}

/** Query of `GET /projects/{projectId}/task-outlets` (ADR-0057 п. 2). */
export interface TaskOutletQuery {
  search?: string | undefined;
  outletId?: string | undefined;
  limit: number;
}

/** Body of `PUT /tasks/{uuid}`. */
export interface TaskInput {
  assigneeId: string;
  outletId: string;
  dueDate: string;
  description: string;
  photoRequired: boolean;
  examplePhotoId: string | null;
}

/** Body of `PATCH /tasks/{uuid}`: a field left out keeps its value. */
export interface TaskChange {
  description?: string | undefined;
  dueDate?: string | undefined;
  cancel?: boolean | undefined;
}

/** Body of `POST /projects/{projectId}/tasks` (admin app): one task per item. */
export interface AdminTaskInput {
  items: { outletId: string; assigneeId: string }[];
  dueDate: string;
  description: string;
  photoRequired: boolean;
  /** JPEG bytes of the example photo; shared by every task of the request. */
  examplePhoto: Buffer | undefined;
}

export interface AdminTaskQuery {
  status?: TaskStatus | undefined;
  assigneeId?: string | undefined;
  outletId?: string | undefined;
  dueFrom?: string | undefined;
  dueTo?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

export interface PhotoFile {
  sizeBytes: number;
  sha256: string;
}

export type UploadLink = { uploaded: true } | ({ uploaded: false } & UploadUrl);

export interface TasksServiceDeps {
  appDb: AppDatabase;
  adminScope(user: CurrentUser, projectId: string): Promise<AdminProjectScope | undefined>;
  org: OrgStructure;
  outlets: Pick<VisitOutlets, "describe">;
  targets: TaskOutlets;
  results: TaskResults;
  settings: Pick<ProjectSettings, "timezone" | "photoRetentionMonths">;
  storage: PhotoStorage | undefined;
  now: () => Date;
}

/**
 * Who acts in a project: the context to read under and what they may see (ADR-0054 п. 1). A
 * supervisor sees the tasks they set and those of their subtree; the others every task.
 */
interface Actor {
  tenantId: string;
  projectId: string;
  userId: string;
  supervisor: boolean;
  app: "mobile" | "admin";
}

/** Calendar date of `instant` in the IANA time zone `timezone`. */
export function localDate(timezone: string, instant: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Effective status of a stored task at `now`. */
export const effectiveStatus = (row: TaskRow, now: Date): TaskStatus =>
  row.status === "open" && now.getTime() >= row.expiresAt.getTime() ? "expired" : row.status;

/**
 * SHA-256 of the canonical body of `PUT` (ADR-0054 п. 2): fixed key order, ids in lower case,
 * so the same task sent again — by another build or with other spacing — has the same hash.
 */
export function taskContentHash(input: TaskInput): string {
  const canonical = JSON.stringify([
    input.assigneeId.toLowerCase(),
    input.outletId.toLowerCase(),
    input.dueDate,
    input.description,
    input.photoRequired,
    input.examplePhotoId?.toLowerCase() ?? null,
  ]);
  return createHash("sha256").update(canonical, "utf8").digest("hex");
}

/**
 * Object key of an example photo (ADR-0054 п. 5), the month of the server clock when the task is
 * set: `{project}/tasks/{yyyy}/{mm}/{task}/{photo}.jpg` for the phone, whose photo id comes from the
 * device — the task id keeps another task off the same object; `{project}/tasks/{yyyy}/{mm}/{photo}.jpg`
 * for the admin app, which generates the id and shares the file among the tasks of one request.
 */
export const examplePhotoKey = (projectId: string, photoId: string, at: Date, taskId?: string) =>
  `${projectId}/tasks/${at.toISOString().slice(0, 4)}/${at.toISOString().slice(5, 7)}/${taskId ? `${taskId.toLowerCase()}/` : ""}${photoId.toLowerCase()}.jpg`;

/** A JPEG file starts with the SOI marker and another marker. */
const isJpeg = (bytes: Buffer) =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

// Cursor of the admin list: the position of the last row, base64url of a JSON array.
export const encodeCursor = (row: { dueDate: string; id: string }) =>
  Buffer.from(JSON.stringify([row.dueDate, row.id])).toString("base64url");

export function decodeCursor(text: string): { dueDate: string; id: string } | undefined {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      typeof value[0] === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value[0]) &&
      typeof value[1] === "string" &&
      /^[0-9a-f-]{36}$/i.test(value[1])
    ) {
      return { dueDate: value[0], id: value[1] };
    }
  } catch {
    // not ours
  }
  return undefined;
}

export class TasksService {
  private readonly deps: TasksServiceDeps;

  constructor(deps: TasksServiceDeps) {
    this.deps = deps;
  }

  // -------------------------------------------------------------------------------------------
  // Who acts

  /** A mobile request: the user's mobile project; only a supervisor sets and changes tasks. */
  private mobileActor(user: CurrentUser, projectId: string): Actor | undefined {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return undefined;
    const role = user.memberships.find((m) => m.projectId === projectId)?.role;
    return { ...ctx, supervisor: role === "supervisor", app: "mobile" };
  }

  /** An admin request: Platform admin, Project admin, supervisor; the observer is refused. */
  private async adminActor(user: CurrentUser, projectId: string): Promise<Result<Actor>> {
    const scope = await this.deps.adminScope(user, projectId);
    if (!scope) return fail("not_found");
    if (scope.role === "observer") return fail("forbidden");
    return {
      ok: true,
      value: {
        tenantId: scope.tenantId,
        projectId,
        userId: user.id,
        supervisor: scope.role === "supervisor",
        app: "admin",
      },
    };
  }

  private async timezone(tx: Transaction, projectId: string): Promise<string> {
    const timezone = await this.deps.settings.timezone(tx, projectId);
    if (!timezone) throw new Error(`project ${projectId} not visible in its context`);
    return timezone;
  }

  /** Assignees whose tasks a supervisor sees; `undefined` — every task (admins). */
  private async team(tx: Transaction, actor: Actor): Promise<string[] | undefined> {
    return actor.supervisor ? this.deps.org.subtree(tx, actor.projectId, actor.userId) : undefined;
  }

  private static sees(task: TaskRow, actor: Actor, team: readonly string[] | undefined): boolean {
    return team === undefined || task.authorId === actor.userId || team.includes(task.assigneeId);
  }

  /**
   * Who changes a task (ADR-0054 п. 1): admins, its author, a supervisor of its assignee — but not
   * the assignee: a supervisor who does a task set to them by their own supervisor or an admin sees
   * it and does not change it.
   */
  private static manages(
    task: TaskRow,
    actor: Actor,
    team: readonly string[] | undefined,
  ): boolean {
    return (
      team === undefined ||
      task.authorId === actor.userId ||
      (task.assigneeId !== actor.userId && team.includes(task.assigneeId))
    );
  }

  /**
   * A new task tells its assignee (ADR-0116 п. 6, ADR-0118): a visible push; a task set to oneself
   * only syncs the other devices.
   */
  private static async announce(
    tx: Transaction,
    task: { id: string; authorId: string; assigneeId: string },
  ): Promise<void> {
    await pushOutbox.enqueue(
      tx,
      task.assigneeId === task.authorId
        ? { kind: "sync", userIds: [task.assigneeId] }
        : { kind: "task.assigned", taskId: task.id, userIds: [task.assigneeId] },
    );
  }

  private view(row: TaskRow): TaskView {
    return { ...row, effectiveStatus: effectiveStatus(row, this.deps.now()) };
  }

  /**
   * The assignee and the outlet of a new task (ADR-0054 п. 1): a supervisor sets tasks only to
   * their subtree (403); the assignee is an active field worker or supervisor of the project, the
   * outlet an active outlet of the project.
   */
  private async checkTarget(
    tx: Transaction,
    actor: Actor,
    team: readonly string[] | undefined,
    target: { assigneeId: string; outletId: string },
  ): Promise<Failure | undefined> {
    if (team !== undefined && !team.includes(target.assigneeId.toLowerCase())) return "forbidden";
    const member = await this.deps.org.member(tx, actor.projectId, target.assigneeId);
    if (!member || !ASSIGNEE_ROLES.includes(member.role) || member.deactivated) {
      return "invalid_assignee";
    }
    const [outlet] = await this.deps.outlets.describe(tx, [target.outletId]);
    if (!outlet?.active) return "invalid_outlet";
    return undefined;
  }

  // -------------------------------------------------------------------------------------------
  // Mobile

  /**
   * `PUT /tasks/{uuid}` (RFC-1, ADR-0054 п. 2): idempotent by UUID and body hash. A repeat answers
   * the task as it is now, even changed or cancelled since.
   */
  async put(
    user: CurrentUser,
    projectId: string,
    taskId: string,
    input: TaskInput,
    log: FastifyBaseLogger,
  ): Promise<Result<{ created: boolean; task: TaskView }>> {
    const actor = this.mobileActor(user, projectId);
    if (!actor?.supervisor) return fail("forbidden");
    const hash = taskContentHash(input);
    const id = taskId.toLowerCase();
    const result = await this.deps.appDb.withContext(actor, async (tx) => {
      await lockChangeSeq(tx, projectId);
      const timezone = await this.timezone(tx, projectId);
      const existing = await findTask(tx, id, timezone, { lock: true });
      if (existing) {
        return existing.authorId === actor.userId && existing.contentHash === hash
          ? ({ ok: true, value: { created: false, row: existing } } as const)
          : fail("conflict");
      }
      const team = await this.team(tx, actor);
      const refused = await this.checkTarget(tx, actor, team, input);
      if (refused) return fail(refused);
      const photoId = input.examplePhotoId?.toLowerCase();
      const inserted = await insertTask(tx, {
        id,
        tenantId: actor.tenantId,
        projectId,
        authorId: actor.userId,
        assigneeId: input.assigneeId.toLowerCase(),
        outletId: input.outletId.toLowerCase(),
        dueDate: input.dueDate,
        description: input.description,
        photoRequired: input.photoRequired,
        contentHash: hash,
        examplePhoto: photoId
          ? { id: photoId, storageKey: examplePhotoKey(projectId, photoId, this.deps.now(), id) }
          : undefined,
      });
      // The id is taken by a task of another project, invisible under RLS.
      if (!inserted) return fail("conflict");
      const row = await findTask(tx, id, timezone);
      if (!row) throw new Error(`task ${id} vanished`);
      await TasksService.announce(tx, row);
      return { ok: true, value: { created: true, row } } as const;
    });
    if (!result.ok) return result;
    if (result.value.created) {
      log.info({ task_id: id, project_id: projectId, user_id: user.id }, "tasks.created");
    }
    return {
      ok: true,
      value: { created: result.value.created, task: this.view(result.value.row) },
    };
  }

  /** `PATCH /tasks/{uuid}` of the mobile app: a supervisor only. */
  async mobileChange(
    user: CurrentUser,
    projectId: string,
    taskId: string,
    change: TaskChange,
    log: FastifyBaseLogger,
  ): Promise<Result<TaskView>> {
    const actor = this.mobileActor(user, projectId);
    if (!actor?.supervisor) return fail("forbidden");
    return this.change(actor, taskId, change, log);
  }

  /**
   * The example photo of the user's task (ADR-0054 п. 5): only its author uploads it; one answer,
   * 404 `photo_not_found`, for no such task, a task of someone else and a task without a photo.
   */
  private async ownExample(
    actor: Actor,
    taskId: string,
  ): Promise<{ row: TaskRow; key: string } | undefined> {
    const row = await this.deps.appDb.withContext(actor, async (tx) =>
      findTask(tx, taskId.toLowerCase(), await this.timezone(tx, actor.projectId)),
    );
    if (!row || row.authorId !== actor.userId || !row.examplePhotoStorageKey) return undefined;
    return { row, key: row.examplePhotoStorageKey };
  }

  /** `upload-url` of the example photo: as that of a visit photo (ADR-0018, ADR-0020). */
  async exampleUploadUrl(
    user: CurrentUser,
    projectId: string,
    taskId: string,
    file: PhotoFile | undefined,
  ): Promise<Result<UploadLink>> {
    const actor = this.mobileActor(user, projectId);
    if (!actor) return fail("forbidden");
    const { storage } = this.deps;
    if (!storage) return fail("storage_unavailable");
    const own = await this.ownExample(actor, taskId);
    if (!own) return fail("photo_not_found");
    if (own.row.examplePhotoUploadedAt) return { ok: true, value: { uploaded: true } };
    if (file && file.sizeBytes > PHOTO_MAX_BYTES) return fail("too_large");
    const link = await storage.uploadUrl(own.key, this.deps.now(), file?.sizeBytes);
    return { ok: true, value: { uploaded: false, ...link } };
  }

  /**
   * `complete` of the example photo: HEAD, size, then the task is marked (its `change_seq` moves,
   * the assignee gets «uploaded» with the next pull). Checks in the order of a visit photo.
   */
  async exampleComplete(
    user: CurrentUser,
    projectId: string,
    taskId: string,
    file: PhotoFile,
    log: FastifyBaseLogger,
  ): Promise<Result<{ photoId: string; uploadedAt: Date; expiresAt: Date }>> {
    const actor = this.mobileActor(user, projectId);
    if (!actor) return fail("forbidden");
    const { storage } = this.deps;
    if (!storage) return fail("storage_unavailable");
    const own = await this.ownExample(actor, taskId);
    if (!own) return fail("photo_not_found");
    if (!own.row.examplePhotoUploadedAt) {
      const size = await storage.objectSize(own.key);
      if (size === undefined) return fail("not_uploaded");
      if (size > PHOTO_MAX_BYTES) {
        await storage.deleteObject(own.key);
        log.warn({ task_id: own.row.id, size_bytes: size }, "tasks.example_photo_too_large");
        return fail("too_large");
      }
      if (size !== file.sizeBytes) return fail("size_mismatch");
    }
    return this.deps.appDb.withContext(actor, async (tx) => {
      await lockChangeSeq(tx, projectId);
      const timezone = await this.timezone(tx, projectId);
      const months = await this.deps.settings.photoRetentionMonths(tx, projectId);
      if (months === undefined) throw new Error(`project ${projectId} not visible in its context`);
      const at = this.deps.now();
      const marked =
        !own.row.examplePhotoUploadedAt &&
        (await markExampleUploaded(tx, own.row.id, {
          ...file,
          at,
          expiresAt: await plusMonths(tx, at, months),
        }));
      const row = await findTask(tx, own.row.id, timezone);
      if (!row?.examplePhotoUploadedAt || !row.examplePhotoId) {
        throw new Error(`task ${own.row.id}: example photo not marked`);
      }
      // A repeat (or a concurrent `complete` that won): the same size and SHA-256 only.
      if (
        !marked &&
        (row.examplePhotoSizeBytes !== file.sizeBytes || row.examplePhotoSha256 !== file.sha256)
      ) {
        return fail("photo_conflict");
      }
      if (marked) {
        // The assignee gets «uploaded» with the next pull: their phones sync now.
        await pushOutbox.enqueue(tx, { kind: "sync", userIds: [row.assigneeId] });
        log.info(
          { task_id: row.id, project_id: projectId, user_id: user.id },
          "tasks.example_photo_uploaded",
        );
      }
      return {
        ok: true,
        value: {
          photoId: row.examplePhotoId,
          uploadedAt: row.examplePhotoUploadedAt,
          // Stored since task 7.4; a retention changed since the upload has moved it (ADR-0086).
          expiresAt:
            row.examplePhotoExpiresAt ?? (await plusMonths(tx, row.examplePhotoUploadedAt, months)),
        },
      } as const;
    });
  }

  /**
   * Link to the uploaded example photo for the phone (ADR-0054 п. 5): to anyone who sees the task —
   * its assignee, its author, a supervisor of the assignee.
   */
  async exampleDownload(
    user: CurrentUser,
    projectId: string,
    taskId: string,
  ): Promise<Result<DownloadUrl>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return fail("forbidden");
    const { storage } = this.deps;
    if (!storage) return fail("storage_unavailable");
    const row = await this.deps.appDb.withContext(ctx, async (tx) => {
      const found = await findTask(tx, taskId.toLowerCase(), await this.timezone(tx, projectId));
      if (!found) return undefined;
      if (found.assigneeId === ctx.userId || found.authorId === ctx.userId) return found;
      const team = await this.deps.org.subtree(tx, projectId, ctx.userId);
      return team.includes(found.assigneeId) ? found : undefined;
    });
    // Deleted by retention (ADR-0086): gone like a photo never uploaded.
    if (!row?.examplePhotoUploadedAt || !row.examplePhotoStorageKey || row.examplePhotoDeletedAt) {
      return fail("photo_not_found");
    }
    return {
      ok: true,
      value: await storage.downloadUrl(row.examplePhotoStorageKey, this.deps.now()),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Both apps

  /**
   * Change or cancellation (RFC-1 «последняя запись выигрывает», Г5): a done task — 409
   * `task_closed`; a cancelled one too, except a repeated cancellation (nothing changes).
   */
  private async change(
    actor: Actor,
    taskId: string,
    change: TaskChange,
    log: FastifyBaseLogger,
  ): Promise<Result<TaskView>> {
    const id = taskId.toLowerCase();
    const result = await this.deps.appDb.withContext(actor, async (tx) => {
      await lockChangeSeq(tx, actor.projectId);
      const timezone = await this.timezone(tx, actor.projectId);
      const task = await findTask(tx, id, timezone, { lock: true });
      const team = await this.team(tx, actor);
      if (!task || !TasksService.sees(task, actor, team)) return fail("not_found");
      if (!TasksService.manages(task, actor, team)) return fail("forbidden");
      if (task.status === "done") return fail("task_closed");
      const edits = change.description !== undefined || change.dueDate !== undefined;
      if (task.status === "cancelled") {
        return edits
          ? fail("task_closed")
          : ({ ok: true, value: { row: task, changed: false } } as const);
      }
      if (
        actor.app === "admin" &&
        change.dueDate !== undefined &&
        change.dueDate < localDate(timezone, this.deps.now())
      ) {
        return fail("invalid", "body/due_date", `body/due_date ${messages().tasks.dueBeforeToday}`);
      }
      await updateTask(tx, id, {
        description: change.description,
        dueDate: change.dueDate,
        cancelledAt: change.cancel ? this.deps.now() : undefined,
      });
      const row = await findTask(tx, id, timezone);
      if (!row) throw new Error(`task ${id} vanished`);
      await pushOutbox.enqueue(tx, { kind: "sync", userIds: [row.assigneeId] });
      return { ok: true, value: { row, changed: true } } as const;
    });
    if (!result.ok) return result;
    if (result.value.changed) {
      log.info(
        {
          task_id: id,
          project_id: actor.projectId,
          user_id: actor.userId,
          cancelled: change.cancel === true,
        },
        "tasks.changed",
      );
    }
    return { ok: true, value: this.view(result.value.row) };
  }

  // -------------------------------------------------------------------------------------------
  // Admin

  /** `PATCH /projects/{projectId}/tasks/{taskId}` of the admin app. */
  async adminChange(
    user: CurrentUser,
    projectId: string,
    taskId: string,
    change: TaskChange,
    log: FastifyBaseLogger,
  ): Promise<Result<TaskView>> {
    const actor = await this.adminActor(user, projectId);
    if (!actor.ok) return actor;
    return this.change(actor.value, taskId, change, log);
  }

  /** Checks every item; the first refusal names its item (`body/items/N/...`). */
  private async checkItems(
    tx: Transaction,
    actor: Actor,
    items: AdminTaskInput["items"],
  ): Promise<Refusal | undefined> {
    const team = await this.team(tx, actor);
    const pairs = new Set<string>();
    for (const [n, item] of items.entries()) {
      // The same outlet and assignee twice in one request is a mistake, not two tasks.
      const pair = `${item.outletId}/${item.assigneeId}`.toLowerCase();
      if (pairs.has(pair)) {
        return fail(
          "invalid",
          `body/items/${n}`,
          `body/items/${n} ${messages().tasks.itemRepeats}`,
        );
      }
      pairs.add(pair);
      const refused = await this.checkTarget(tx, actor, team, item);
      if (refused === "forbidden") return fail("forbidden");
      if (refused === "invalid_assignee") {
        return fail(
          "invalid",
          `body/items/${n}/assignee_id`,
          `body/items/${n}/assignee_id ${messages().tasks.itemAssignee}`,
        );
      }
      if (refused) {
        return fail(
          "invalid",
          `body/items/${n}/outlet_id`,
          `body/items/${n}/outlet_id ${messages().tasks.itemOutlet}`,
        );
      }
    }
    return undefined;
  }

  /**
   * `POST /projects/{projectId}/tasks` (В2, ADR-0054 п. 5): one task per item, ids from the server.
   * The example photo is stored once, after the checks and before the tasks are written; every task
   * of the request refers to it.
   */
  async adminCreate(
    user: CurrentUser,
    projectId: string,
    input: AdminTaskInput,
    log: FastifyBaseLogger,
  ): Promise<Result<AdminTask[]>> {
    const scoped = await this.adminActor(user, projectId);
    if (!scoped.ok) return scoped;
    const actor = scoped.value;
    const photo = input.examplePhoto;
    if (photo) {
      if (!this.deps.storage) return fail("storage_unavailable");
      if (photo.length > PHOTO_MAX_BYTES) {
        return fail(
          "invalid",
          "body/example_photo",
          `body/example_photo ${messages().tasks.photoAtMost(PHOTO_MAX_BYTES / (1024 * 1024))}`,
        );
      }
      if (!isJpeg(photo)) {
        return fail(
          "invalid",
          "body/example_photo",
          `body/example_photo ${messages().tasks.photoJpeg}`,
        );
      }
    }
    const checked = await this.deps.appDb.withContext(actor, async (tx) => {
      const timezone = await this.timezone(tx, projectId);
      if (input.dueDate < localDate(timezone, this.deps.now())) {
        return fail("invalid", "body/due_date", `body/due_date ${messages().tasks.dueBeforeToday}`);
      }
      return (
        (await this.checkItems(tx, actor, input.items)) ?? ({ ok: true, value: undefined } as const)
      );
    });
    if (!checked.ok) return checked;

    const now = this.deps.now();
    let stored: { id: string; storageKey: string; sizeBytes: number; sha256: string } | undefined;
    if (photo && this.deps.storage) {
      const photoId = randomUUID();
      const storageKey = examplePhotoKey(projectId, photoId, now);
      await this.deps.storage.putObject(storageKey, photo);
      stored = {
        id: photoId,
        storageKey,
        sizeBytes: photo.length,
        sha256: createHash("sha256").update(photo).digest("hex"),
      };
    }
    const result = await this.deps.appDb.withContext(actor, async (tx) => {
      await lockChangeSeq(tx, projectId);
      // Again under the lock: a member or an outlet may have changed while the photo was stored.
      const refused = await this.checkItems(tx, actor, input.items);
      if (refused) return refused;
      let examplePhoto: Parameters<typeof insertTask>[1]["examplePhoto"];
      if (stored) {
        const months = await this.deps.settings.photoRetentionMonths(tx, projectId);
        if (months === undefined)
          throw new Error(`project ${projectId} not visible in its context`);
        const { id, storageKey, sizeBytes, sha256 } = stored;
        examplePhoto = {
          id,
          storageKey,
          uploaded: { sizeBytes, sha256, at: now, expiresAt: await plusMonths(tx, now, months) },
        };
      }
      const ids: string[] = [];
      for (const item of input.items) {
        const id = randomUUID();
        await insertTask(tx, {
          id,
          tenantId: actor.tenantId,
          projectId,
          authorId: actor.userId,
          assigneeId: item.assigneeId.toLowerCase(),
          outletId: item.outletId.toLowerCase(),
          dueDate: input.dueDate,
          description: input.description,
          photoRequired: input.photoRequired,
          contentHash: null,
          examplePhoto,
        });
        ids.push(id);
      }
      const timezone = await this.timezone(tx, projectId);
      const rows: TaskRow[] = [];
      for (const id of ids) {
        const row = await findTask(tx, id, timezone);
        if (!row) throw new Error(`task ${id} vanished`);
        await TasksService.announce(tx, row);
        rows.push(row);
      }
      return { ok: true, value: await this.describe(tx, projectId, rows) } as const;
    });
    if (!result.ok) return result;
    for (const task of result.value) {
      log.info({ task_id: task.id, project_id: projectId, user_id: user.id }, "tasks.created");
    }
    return result;
  }

  /** Names of the people and outlets of `rows`, in the same transaction. */
  private async describe(
    tx: Transaction,
    projectId: string,
    rows: TaskRow[],
  ): Promise<AdminTask[]> {
    if (rows.length === 0) return [];
    const members = new Map(
      (await this.deps.org.members(tx, projectId)).map((m) => [m.id, m.name] as const),
    );
    const outlets = new Map(
      (await this.deps.outlets.describe(tx, [...new Set(rows.map((r) => r.outletId))])).map(
        (o) => [o.id, o] as const,
      ),
    );
    return rows.map((row) => {
      const outlet = outlets.get(row.outletId);
      // A task refers to an outlet of its project (foreign key); outlets are never deleted.
      if (!outlet) throw new Error(`task ${row.id}: outlet ${row.outletId} not visible`);
      return {
        ...this.view(row),
        assignee: { id: row.assigneeId, name: members.get(row.assigneeId) ?? null },
        author: { id: row.authorId, name: members.get(row.authorId) ?? null },
        outlet,
      };
    });
  }

  /** `GET /projects/{projectId}/tasks`: the tasks the user sees, latest due date first. */
  async adminList(
    user: CurrentUser,
    projectId: string,
    query: AdminTaskQuery,
  ): Promise<Result<{ tasks: AdminTask[]; nextCursor: string | null }>> {
    const scoped = await this.adminActor(user, projectId);
    if (!scoped.ok) return scoped;
    const actor = scoped.value;
    const after = query.cursor === undefined ? undefined : decodeCursor(query.cursor);
    if (query.cursor !== undefined && !after) return fail("invalid_cursor");
    return this.deps.appDb.withContext(actor, async (tx) => {
      const timezone = await this.timezone(tx, projectId);
      const team = await this.team(tx, actor);
      const rows = await listTasks(tx, timezone, this.deps.now(), {
        status: query.status,
        assigneeId: query.assigneeId,
        outletId: query.outletId,
        dueFrom: query.dueFrom,
        dueTo: query.dueTo,
        visibleTo: team === undefined ? undefined : { userId: actor.userId, assignees: team },
        after,
        limit: query.limit + 1,
      });
      const page = rows.slice(0, query.limit);
      const last = page.at(-1);
      return {
        ok: true,
        value: {
          tasks: await this.describe(tx, projectId, page),
          nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null,
        },
      } as const;
    });
  }

  /** `GET /projects/{projectId}/tasks/{taskId}`: the card; a task the user does not see — 404. */
  async adminGet(
    user: CurrentUser,
    projectId: string,
    taskId: string,
  ): Promise<Result<AdminTaskCard>> {
    const scoped = await this.adminActor(user, projectId);
    if (!scoped.ok) return scoped;
    const actor = scoped.value;
    const found = await this.deps.appDb.withContext(actor, async (tx) => {
      const row = await findTask(tx, taskId.toLowerCase(), await this.timezone(tx, projectId));
      if (!row) return undefined;
      const team = await this.team(tx, actor);
      if (!TasksService.sees(row, actor, team)) return undefined;
      const [described] = await this.describe(tx, projectId, [row]);
      if (!described) return undefined;
      // The result is a part of the task: whoever sees the task sees it (ADR-0057 п. 3).
      return {
        task: described,
        results: await this.deps.results.forTask(tx, row.id),
        canChange: TasksService.manages(row, actor, team),
      };
    });
    if (!found) return fail("not_found");
    const { task } = found;
    const { storage } = this.deps;
    const now = this.deps.now();
    const link = async (p: { uploadStatus: string; storageKey: string; deletedAt: Date | null }) =>
      p.uploadStatus === "uploaded" && !p.deletedAt && storage
        ? await storage.downloadUrl(p.storageKey, now)
        : undefined;
    const examplePhotoLink =
      storage &&
      task.examplePhotoUploadedAt &&
      task.examplePhotoStorageKey &&
      !task.examplePhotoDeletedAt
        ? await storage.downloadUrl(task.examplePhotoStorageKey, now)
        : undefined;
    // Results come only from visits of the assignee (ADR-0055 п. 2), whose name the task has.
    const results = await Promise.all(
      found.results.map(async (r) => ({
        ...r,
        author:
          r.visit.userId === task.assignee.id ? task.assignee : { id: r.visit.userId, name: null },
        photos: await Promise.all(r.photos.map(async (p) => ({ ...p, link: await link(p) }))),
      })),
    );
    return {
      ok: true,
      value: { ...task, examplePhotoLink, results, canChange: found.canChange },
    };
  }

  /**
   * `GET /projects/{projectId}/task-assignees` (ADR-0057 п. 1): active field workers and
   * supervisors a task can be set to by the user — a supervisor's subtree, themselves included.
   */
  async adminAssignees(user: CurrentUser, projectId: string): Promise<Result<OrgMember[]>> {
    const scoped = await this.adminActor(user, projectId);
    if (!scoped.ok) return scoped;
    const actor = scoped.value;
    return this.deps.appDb.withContext(actor, async (tx) => {
      const team = await this.team(tx, actor);
      const members = await this.deps.org.members(tx, projectId);
      return {
        ok: true,
        value: members.filter(
          (m) =>
            ASSIGNEE_ROLES.includes(m.role) &&
            !m.deactivated &&
            (team === undefined || team.includes(m.id)),
        ),
      } as const;
    });
  }

  /**
   * `GET /projects/{projectId}/task-outlets` (ADR-0057 п. 2): active outlets with their assignees;
   * a supervisor — only those assigned to the active people of their subtree, with only them.
   */
  async adminOutlets(
    user: CurrentUser,
    projectId: string,
    query: TaskOutletQuery,
  ): Promise<Result<TaskOutlet[]>> {
    const scoped = await this.adminActor(user, projectId);
    if (!scoped.ok) return scoped;
    const actor = scoped.value;
    return this.deps.appDb.withContext(actor, async (tx) => {
      const team = await this.team(tx, actor);
      // Tasks go only to active people (`task-assignees`): a deactivated one's outlets are not
      // the team's.
      const active =
        team &&
        (await this.deps.org.members(tx, projectId))
          .filter((m) => !m.deactivated && team.includes(m.id))
          .map((m) => m.id);
      const value = await this.deps.targets.page(tx, {
        search: query.search,
        outletId: query.outletId?.toLowerCase(),
        assignedTo: active,
        limit: query.limit,
      });
      return { ok: true, value } as const;
    });
  }
}
