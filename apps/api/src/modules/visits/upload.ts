// Visit acceptance `PUT /visits/{uuid}` (RFC-1 «Синхронизация вверх», ADR-0017, ADR-0027,
// ADR-0040). The repeat check comes first, then a correction of a received visit or the checks of a
// new one; everything runs in one transaction with the project context. Refusals go to the journal.
import {
  type Answer,
  type AnswerError,
  parseVisitConfig,
  type Template,
  validateAnswers,
  withoutHidden,
} from "@sfa/config";
import { type AppDatabase, lockChangeSeqShared, type Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type { VisitOutlet, VisitOutlets, VisitProducts } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import type { VisitPlans } from "../plans/index.ts";
import type { ProjectSettings } from "../projects/index.ts";
import {
  checkContext,
  contentHash,
  correctionTime,
  geofence,
  isHeaderOnly,
  localDate,
  lowerIds,
  photoKey,
  photoProducts,
  snapshotProductIds,
  storedAnswers,
  type VisitContextInput,
} from "./accept.ts";
import {
  deleteAnswers,
  editWindowEnd,
  findVisit,
  insertContent,
  insertRejection,
  insertVisit,
  keepPhoto,
  type Location,
  type NewPhoto,
  type ProjectContext,
  pendingPhotoIds,
  removePhotosExcept,
  type StoredVisit,
  takenPhotoIds,
  updateContent,
  VisitRepository,
  visitPhotoIds,
} from "./repository.ts";

export interface LocationInput {
  latitude: number;
  longitude: number;
  accuracy_m?: number | null | undefined;
}

/** The body of `PUT /visits/{uuid}` after the request schema (ADR-0017, ADR-0040 п. 1). */
export interface VisitUpload {
  outlet_id: string;
  config_version: number;
  template_key: string;
  revision: number;
  /** Absent — completed (builds before slice 3). */
  status?: "completed" | "cancelled" | null | undefined;
  started_at: string;
  /** Required for a completed visit, absent for a cancelled one (the schema checks it). */
  finished_at?: string | null | undefined;
  start?: LocationInput | null | undefined;
  finish?: LocationInput | null | undefined;
  answers: Answer[];
  photos: {
    id: string;
    question_key: string;
    taken_at: string;
    location?: LocationInput | null | undefined;
    source: "camera" | "gallery";
  }[];
  /** ADR-0027: absent or null — a visit of a build before slice 2. */
  context?: VisitContextInput | null | undefined;
  /** ADR-0040 п. 2: with `status: cancelled` only (the schema checks it). */
  cancel_reason?: string | null | undefined;
  cancel_comment?: string | null | undefined;
  cancelled_at?: string | null | undefined;
  /** Device time of finishing the correction; required with `revision` > 1. */
  corrected_at?: string | null | undefined;
  /** By the monotonic clock of the device (Г4). */
  duration_seconds?: number | null | undefined;
}

/** ADR-0017 п. 5, ADR-0040 п. 8: why a visit is rejected for good (409, 422). */
export type RejectionCode =
  | "conflict"
  | "invalid_answers"
  | "unknown_outlet"
  | "unknown_config_version"
  | "unknown_template"
  | "outlet_not_assigned"
  | "correction_not_supported"
  | "invalid_photos"
  | "edit_window_closed"
  | "invalid_cancellation"
  | "unknown_cancel_reason";

/** `created` — 201, a visit new to the server; otherwise 200 (a repeat or a correction). */
export type UploadResult =
  | { ok: true; created: boolean; missingPhotoIds: string[] }
  | { ok: false; reason: "forbidden" }
  | { ok: false; reason: "rejected"; code: RejectionCode; errors?: AnswerError[] };

type Rejected = Extract<UploadResult, { reason: "rejected" }>;

const rejected = (code: RejectionCode, errors?: AnswerError[]): Rejected =>
  errors
    ? { ok: false, reason: "rejected", code, errors }
    : { ok: false, reason: "rejected", code };

/** A failure of the transaction that is a rejection, not a server error. */
class Rejection extends Error {
  readonly code: RejectionCode;
  constructor(code: RejectionCode) {
    super(code);
    this.code = code;
  }
}

const location = (l: LocationInput | null | undefined): Location | null =>
  l ? { latitude: l.latitude, longitude: l.longitude, accuracyM: l.accuracy_m ?? null } : null;

/** A unique violation on `visit` or `photo`: the id is taken by a row RLS does not show. */
function isTakenId(err: unknown): boolean {
  const e = err as { code?: unknown; table?: unknown; cause?: unknown };
  if (e?.code === "23505" && typeof e.table === "string") {
    return e.table === "visit" || e.table.startsWith("photo");
  }
  return e?.cause !== undefined && isTakenId(e.cause);
}

const isCancelled = (body: VisitUpload) => body.status === "cancelled";

/**
 * ADR-0040 п. 3: a correction changes the content only — the outlet, the version, the template and
 * the start (time and coordinates) stay as received.
 */
const sameHeader = (stored: StoredVisit, body: VisitUpload) =>
  stored.outletId === body.outlet_id &&
  stored.configVersion === body.config_version &&
  stored.templateKey === body.template_key &&
  stored.startedAt.getTime() === new Date(body.started_at).getTime() &&
  stored.startedLatitude === (body.start?.latitude ?? null) &&
  stored.startedLongitude === (body.start?.longitude ?? null);

export interface UploadDeps {
  appDb: AppDatabase;
  outlets: VisitOutlets;
  products: VisitProducts;
  configs: ConfigDocuments;
  plans: VisitPlans;
  projects: ProjectSettings;
  now: () => Date;
}

/** One upload inside the transaction. */
interface Attempt {
  ctx: ProjectContext;
  id: string;
  body: VisitUpload;
  hash: string;
  deviceTime: Date;
  receivedAt: Date;
  userId: string;
}

/** A visit that passed the checks: what is stored of it. */
interface Checked {
  outlet: VisitOutlet;
  template: Template;
  answers: Answer[];
  /** SKU of the answer of each photo. */
  photoSku: Map<string, string | null>;
}

export class VisitUploads {
  private readonly deps: UploadDeps;
  private readonly visits: VisitRepository;

  constructor(deps: UploadDeps) {
    this.deps = deps;
    this.visits = new VisitRepository(deps.appDb);
  }

  async accept(
    user: CurrentUser,
    projectId: string,
    visitId: string,
    upload: VisitUpload,
    deviceTime: Date,
    log: FastifyBaseLogger,
  ): Promise<UploadResult> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return { ok: false, reason: "forbidden" };
    const id = visitId.toLowerCase();
    const body = lowerIds(upload);
    const hash = contentHash(body);
    const receivedAt = this.deps.now();
    const attempt: Attempt = { ctx, id, body, hash, deviceTime, receivedAt, userId: user.id };
    let result: UploadResult;
    try {
      result = await this.visits.transaction(ctx, async (tx) => {
        // ADR-0040 п. 6: the plan of the project does not change until this visit is committed.
        await lockChangeSeqShared(tx, ctx.projectId);
        const stored = await findVisit(tx, id);
        if (stored) return this.repeatOrCorrect(tx, attempt, stored);
        return this.acceptNew(tx, attempt);
      });
    } catch (err) {
      if (err instanceof Rejection) result = rejected(err.code);
      // The visit or a photo id is taken in another project (ids are unique across projects).
      else if (isTakenId(err)) result = rejected("conflict");
      else throw err;
    }
    if (result.ok) {
      log.info(
        {
          visit_id: id,
          revision: body.revision,
          status: body.status ?? "completed",
          photos: body.photos.length,
          clock_skew_seconds: Math.round((deviceTime.getTime() - receivedAt.getTime()) / 1000),
        },
        result.created ? "visits.accepted" : "visits.repeated_or_corrected",
      );
    } else if (result.reason === "rejected") {
      await this.journal(log, ctx, user.id, id, {
        outletId: body.outlet_id,
        revision: body.revision,
        statusCode: result.code === "conflict" ? 409 : 422,
        code: result.code,
        details: result.errors ?? null,
        deviceTime,
        receivedAt,
      });
    }
    return result;
  }

  /**
   * ADR-0040 п. 9: a body not by the schema (400) goes to the journal too, when the user is a
   * member of the project. `body` is whatever was sent: only `outlet_id` and `revision` of the
   * right type are kept.
   */
  async refusedBody(
    user: CurrentUser,
    projectId: string,
    visitId: string,
    body: unknown,
    message: string,
    deviceTime: Date | null,
    log: FastifyBaseLogger,
  ): Promise<void> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return;
    const sent = (body ?? {}) as { outlet_id?: unknown; revision?: unknown };
    const outletId =
      typeof sent.outlet_id === "string" && UUID.test(sent.outlet_id)
        ? sent.outlet_id.toLowerCase()
        : null;
    const revision =
      Number.isInteger(sent.revision) &&
      (sent.revision as number) > 0 &&
      (sent.revision as number) <= 2 ** 31 - 1
        ? (sent.revision as number)
        : null;
    await this.journal(log, ctx, user.id, visitId.toLowerCase(), {
      outletId,
      revision,
      statusCode: 400,
      code: "bad_request",
      details: { message: message.slice(0, 2000) },
      deviceTime,
      receivedAt: this.deps.now(),
    });
  }

  /** Writes a refusal in its own transaction; a failure is logged, the refusal still goes out. */
  private async journal(
    log: FastifyBaseLogger,
    ctx: ProjectContext,
    userId: string,
    visitId: string,
    r: {
      outletId: string | null;
      revision: number | null;
      statusCode: 400 | 409 | 422;
      code: string;
      details: unknown;
      deviceTime: Date | null;
      receivedAt: Date;
    },
  ): Promise<void> {
    try {
      await this.visits.transaction(ctx, (tx) =>
        insertRejection(tx, {
          tenantId: ctx.tenantId,
          projectId: ctx.projectId,
          userId,
          visitId,
          ...r,
        }),
      );
      log.info({ visit_id: visitId, code: r.code, status: r.statusCode }, "visits.rejected");
    } catch (err) {
      log.error({ err, visit_id: visitId, code: r.code }, "visits.rejection_journal_failed");
    }
  }

  /**
   * The checks of a visit, new or corrected (ADR-0017 п. 5, ADR-0040 п. 2–3), in this order: shape of
   * a cancellation, outlet, version, template, assignment, edit window, reason or context, answers,
   * photos. `date` — the local date of a received visit (a correction keeps its partition).
   */
  private async check(
    tx: Transaction,
    a: Attempt,
    date: string | undefined,
  ): Promise<{ ok: true; checked: Checked; date: string } | Rejected> {
    const { body, ctx } = a;
    if (isCancelled(body) && !isHeaderOnly(body)) return rejected("invalid_cancellation");
    const outlet = await this.deps.outlets.find(tx, body.outlet_id);
    if (!outlet) return rejected("unknown_outlet");
    const document = await this.deps.configs.find(tx, ctx.projectId, body.config_version);
    if (document === undefined) return rejected("unknown_config_version");
    const parsed = parseVisitConfig(document);
    if (!parsed.ok) throw new Error(`config version ${body.config_version} does not parse`);
    const template = parsed.config.templates.find((t) => t.key === body.template_key);
    if (!template) return rejected("unknown_template");
    if (
      template.allow_unplanned !== true &&
      !(await this.deps.outlets.wasAssigned(tx, body.outlet_id, a.userId))
    ) {
      return rejected("outlet_not_assigned");
    }
    const visitDate = date ?? localDate(new Date(body.started_at), outlet.timezone);
    if (body.revision > 1 && !(await this.inEditWindow(tx, a, visitDate, outlet.timezone))) {
      return rejected("edit_window_closed");
    }
    if (isCancelled(body)) {
      const reason = body.cancel_reason ?? "";
      if (!(await this.deps.projects.hasCancelReason(tx, ctx.projectId, reason))) {
        return rejected("unknown_cancel_reason");
      }
      return {
        ok: true,
        checked: { outlet, template, answers: [], photoSku: new Map() },
        date: visitDate,
      };
    }
    // ADR-0027 п. 2: by the context of the visit, not by the current catalog; only the SKU of the
    // snapshots are checked against the project.
    const existing = await this.deps.products.existing(tx, snapshotProductIds(body.context));
    const checked = checkContext(template, body.context, existing);
    if (!checked.ok) return rejected("invalid_answers", checked.errors);
    const context = { ...checked.context, date: visitDate };
    const errors = validateAnswers(template, body.answers, context);
    if (errors.length > 0) return rejected("invalid_answers", errors);
    const answers = storedAnswers(template, withoutHidden(template, body.answers, context));
    const photoSku = photoProducts(template, answers, body.photos);
    if (!photoSku) return rejected("invalid_photos");
    return { ok: true, checked: { outlet, template, answers, photoSku }, date: visitDate };
  }

  /**
   * ADR-0040 п. 3: the correction, by the server clock (its device time moved by the skew of this
   * request), is not after the local midnight following the visit day plus the project's hours.
   */
  private async inEditWindow(
    tx: Transaction,
    a: Attempt,
    date: string,
    timezone: string,
  ): Promise<boolean> {
    const hours = await this.deps.projects.editWindowHours(tx, a.ctx.projectId);
    if (hours === undefined) throw new Error(`project ${a.ctx.projectId} is not in the context`);
    // The schema requires `corrected_at` with a revision above 1.
    const correctedAt = new Date(a.body.corrected_at ?? a.body.started_at);
    const end = await editWindowEnd(tx, date, timezone, hours);
    return correctionTime(correctedAt, a.deviceTime, a.receivedAt).getTime() <= end.getTime();
  }

  private newPhotos(
    a: Attempt,
    date: string,
    checked: Checked,
    ids: ReadonlySet<string>,
  ): NewPhoto[] {
    return a.body.photos
      .filter((p) => ids.has(p.id))
      .map((p) => ({
        id: p.id,
        questionKey: p.question_key,
        productId: checked.photoSku.get(p.id) ?? null,
        storageKey: photoKey(a.ctx.projectId, date, a.id, p.id),
        takenAt: new Date(p.taken_at),
        location: location(p.location),
        source: p.source,
      }));
  }

  private async acceptNew(tx: Transaction, a: Attempt): Promise<UploadResult> {
    const { body, ctx } = a;
    const result = await this.check(tx, a, undefined);
    if (!result.ok) return result;
    const { checked, date } = result;
    const photoIds = body.photos.map((p) => p.id);
    if ((await takenPhotoIds(tx, photoIds)).length > 0) {
      // Taken by this very visit, committed meanwhile by a concurrent repeat, or by another one.
      const stored = await findVisit(tx, a.id);
      return stored ? this.repeatOrCorrect(tx, a, stored) : rejected("conflict");
    }

    const cancelled = isCancelled(body);
    const row = {
      id: a.id,
      tenantId: ctx.tenantId,
      projectId: ctx.projectId,
      userId: a.userId,
      outletId: body.outlet_id,
      configVersion: body.config_version,
      templateKey: body.template_key,
      status: cancelled ? ("cancelled" as const) : ("completed" as const),
      startedAt: new Date(body.started_at),
      start: location(body.start),
      finishedAt: body.finished_at ? new Date(body.finished_at) : null,
      finish: location(body.finish),
      localDate: date,
      deviceTime: a.deviceTime,
      receivedAt: a.receivedAt,
      revision: body.revision,
      contentHash: a.hash,
      context: body.context ?? null,
      cancel: cancelled
        ? {
            reasonKey: body.cancel_reason ?? "",
            comment: body.cancel_comment ?? null,
            cancelledAt: new Date(body.cancelled_at ?? body.started_at),
          }
        : null,
      durationSeconds: body.duration_seconds ?? null,
      ...geofence(body.start, checked.outlet, checked.template),
      visitPlanId:
        (await this.deps.plans.activePlanId(tx, {
          userId: a.userId,
          outletId: body.outlet_id,
          date,
        })) ?? null,
      // ADR-0040 п. 3: corrected on the device before its first upload.
      correctedAt: body.revision > 1 ? a.receivedAt : null,
    };
    if (!(await insertVisit(tx, row))) {
      // Taken meanwhile: by a concurrent repeat (visible) or by another project (invisible).
      const stored = await findVisit(tx, a.id);
      if (!stored) throw new Rejection("conflict");
      return this.repeatOrCorrect(tx, a, stored);
    }
    await insertContent(
      tx,
      row,
      checked.answers.map((x) => ({
        questionKey: x.key,
        productId: x.product ?? null,
        value: x.value,
      })),
      this.newPhotos(a, date, checked, new Set(photoIds)),
    );
    return { ok: true, created: true, missingPhotoIds: photoIds };
  }

  /** RFC-1 шаги 3–4 for a visit the server already has; the row is locked. */
  private async repeatOrCorrect(
    tx: Transaction,
    a: Attempt,
    stored: StoredVisit,
  ): Promise<UploadResult> {
    const target = { id: a.id, localDate: stored.localDate };
    // RFC-1 «Конфликты»: a visit is changed only by its author; another user of the project gets
    // neither a repeat nor a correction of it.
    if (stored.userId !== a.userId) return rejected("conflict");
    if (stored.contentHash === a.hash) {
      return {
        ok: true,
        created: false,
        missingPhotoIds: await pendingPhotoIds(tx, a.id, stored.localDate),
      };
    }
    // Another content: a correction if the revision grew; a cancelled visit is never corrected,
    // and a correction never changes the start (ADR-0040 п. 2–3).
    if (
      a.body.revision <= stored.revision ||
      stored.status !== "completed" ||
      isCancelled(a.body) ||
      !sameHeader(stored, a.body)
    ) {
      return rejected("conflict");
    }
    const result = await this.check(tx, a, stored.localDate);
    if (!result.ok) return result;
    const { checked } = result;
    const own = new Set(await visitPhotoIds(tx, target));
    const added = new Set(a.body.photos.map((p) => p.id).filter((p) => !own.has(p)));
    if ((await takenPhotoIds(tx, [...added], a.id)).length > 0) return rejected("conflict");

    await updateContent(tx, target, {
      revision: a.body.revision,
      contentHash: a.hash,
      finishedAt: a.body.finished_at ? new Date(a.body.finished_at) : null,
      finish: location(a.body.finish),
      durationSeconds: a.body.duration_seconds ?? null,
      context: a.body.context ?? null,
      correctedAt: a.receivedAt,
    });
    await deleteAnswers(tx, target);
    await insertContent(
      tx,
      {
        id: a.id,
        tenantId: a.ctx.tenantId,
        projectId: a.ctx.projectId,
        localDate: stored.localDate,
      },
      checked.answers.map((x) => ({
        questionKey: x.key,
        productId: x.product ?? null,
        value: x.value,
      })),
      this.newPhotos(a, stored.localDate, checked, added),
    );
    for (const p of a.body.photos) {
      if (added.has(p.id)) continue;
      await keepPhoto(tx, target, {
        id: p.id,
        questionKey: p.question_key,
        productId: checked.photoSku.get(p.id) ?? null,
      });
    }
    await removePhotosExcept(
      tx,
      target,
      a.body.photos.map((p) => p.id),
      a.receivedAt,
    );
    return {
      ok: true,
      created: false,
      missingPhotoIds: await pendingPhotoIds(tx, a.id, stored.localDate),
    };
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
