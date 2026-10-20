// Visit acceptance `PUT /visits/{uuid}` (RFC-1 «Синхронизация вверх», ADR-0017, ADR-0027). The
// repeat check comes first, then the checks of a new visit; everything runs in one transaction
// with the project context.
import {
  type Answer,
  type AnswerError,
  parseVisitConfig,
  validateAnswers,
  withoutHidden,
} from "@sfa/config";
import type { AppDatabase, Transaction } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type { VisitOutlets, VisitProducts } from "../catalog/index.ts";
import type { ConfigDocuments } from "../config/index.ts";
import {
  checkContext,
  contentHash,
  localDate,
  lowerIds,
  photoKey,
  photoProducts,
  snapshotProductIds,
  storedAnswers,
  type VisitContextInput,
} from "./accept.ts";
import {
  findVisit,
  insertContent,
  insertVisit,
  type Location,
  type ProjectContext,
  pendingPhotoIds,
  type StoredVisit,
  takenPhotoIds,
  VisitRepository,
} from "./repository.ts";

export interface LocationInput {
  latitude: number;
  longitude: number;
  accuracy_m?: number | null | undefined;
}

/** The body of `PUT /visits/{uuid}` after the request schema (ADR-0017). */
export interface VisitUpload {
  outlet_id: string;
  config_version: number;
  template_key: string;
  revision: number;
  started_at: string;
  finished_at: string;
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
}

/** ADR-0017 п. 5: why a visit is rejected for good (409, 422). */
export type RejectionCode =
  | "conflict"
  | "invalid_answers"
  | "unknown_outlet"
  | "unknown_config_version"
  | "unknown_template"
  | "outlet_not_assigned"
  | "correction_not_supported"
  | "invalid_photos";

export type UploadResult =
  | { ok: true; created: boolean; missingPhotoIds: string[] }
  | { ok: false; reason: "forbidden" }
  | { ok: false; reason: "rejected"; code: RejectionCode; errors?: AnswerError[] };

const rejected = (code: RejectionCode, errors?: AnswerError[]): UploadResult =>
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

export interface UploadDeps {
  appDb: AppDatabase;
  outlets: VisitOutlets;
  products: VisitProducts;
  configs: ConfigDocuments;
  now: () => Date;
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
    try {
      const result = await this.visits.transaction(ctx, async (tx) => {
        const stored = await findVisit(tx, id);
        if (stored) return repeat(tx, id, stored, body, hash);
        return this.acceptNew(tx, ctx, { id, body, hash, deviceTime, receivedAt, userId: user.id });
      });
      if (result.ok && result.created) {
        log.info(
          {
            visit_id: id,
            photos: body.photos.length,
            clock_skew_seconds: Math.round((deviceTime.getTime() - receivedAt.getTime()) / 1000),
          },
          "visits.accepted",
        );
      }
      return result;
    } catch (err) {
      if (err instanceof Rejection) return rejected(err.code);
      // The visit or a photo id is taken in another project (ids are unique across projects).
      if (isTakenId(err)) return rejected("conflict");
      throw err;
    }
  }

  private async acceptNew(
    tx: Transaction,
    ctx: ProjectContext,
    v: {
      id: string;
      body: VisitUpload;
      hash: string;
      deviceTime: Date;
      receivedAt: Date;
      userId: string;
    },
  ): Promise<UploadResult> {
    const { body } = v;
    if (body.revision > 1) return rejected("correction_not_supported");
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
      !(await this.deps.outlets.wasAssigned(tx, body.outlet_id, v.userId))
    ) {
      return rejected("outlet_not_assigned");
    }
    const startedAt = new Date(body.started_at);
    const date = localDate(startedAt, outlet.timezone);
    // ADR-0027 п. 2: by the context of the visit, not by the current catalog; only the SKU of the
    // snapshots are checked against the project.
    const existing = await this.deps.products.existing(tx, snapshotProductIds(body.context));
    const checked = checkContext(template, body.context, existing);
    if (!checked.ok) return rejected("invalid_answers", checked.errors);
    const context = { ...checked.context, date };
    const errors = validateAnswers(template, body.answers, context);
    if (errors.length > 0) return rejected("invalid_answers", errors);
    const answers = storedAnswers(template, withoutHidden(template, body.answers, context));
    const photoSku = photoProducts(template, answers, body.photos);
    if (!photoSku) return rejected("invalid_photos");
    const photoIds = body.photos.map((p) => p.id);
    if ((await takenPhotoIds(tx, photoIds)).length > 0) {
      // Taken by this very visit, committed meanwhile by a concurrent repeat, or by another one.
      const stored = await findVisit(tx, v.id);
      return stored ? repeat(tx, v.id, stored, body, v.hash) : rejected("conflict");
    }

    const row = {
      id: v.id,
      tenantId: ctx.tenantId,
      projectId: ctx.projectId,
      userId: v.userId,
      outletId: body.outlet_id,
      configVersion: body.config_version,
      templateKey: body.template_key,
      startedAt,
      start: location(body.start),
      finishedAt: new Date(body.finished_at),
      finish: location(body.finish),
      localDate: date,
      deviceTime: v.deviceTime,
      receivedAt: v.receivedAt,
      revision: body.revision,
      contentHash: v.hash,
      context: body.context ?? null,
    };
    if (!(await insertVisit(tx, row))) {
      // Taken meanwhile: by a concurrent repeat (visible) or by another project (invisible).
      const stored = await findVisit(tx, v.id);
      if (!stored) throw new Rejection("conflict");
      return repeat(tx, v.id, stored, body, v.hash);
    }
    await insertContent(
      tx,
      row,
      answers.map((a) => ({ questionKey: a.key, productId: a.product ?? null, value: a.value })),
      body.photos.map((p) => ({
        id: p.id,
        questionKey: p.question_key,
        productId: photoSku.get(p.id) ?? null,
        storageKey: photoKey(ctx.projectId, date, v.id, p.id),
        takenAt: new Date(p.taken_at),
        location: location(p.location),
        source: p.source,
      })),
    );
    return { ok: true, created: true, missingPhotoIds: photoIds };
  }
}

/** RFC-1 шаги 3–4 for a visit the server already has. */
async function repeat(
  tx: Transaction,
  id: string,
  stored: StoredVisit,
  body: VisitUpload,
  hash: string,
): Promise<UploadResult> {
  if (stored.contentHash === hash) {
    return {
      ok: true,
      created: false,
      missingPhotoIds: await pendingPhotoIds(tx, id, stored.localDate),
    };
  }
  // Another content: a correction if the revision grew (slice 3), else a conflict.
  return rejected(body.revision > stored.revision ? "correction_not_supported" : "conflict");
}
