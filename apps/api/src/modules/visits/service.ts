// Photo upload of accepted visits (RFC-1 «Фото», task 1.7), reading of visits for the admin app
// (task 1.11) and the sync status of the user (task 3.13). Results are plain values; routes.ts
// turns them into HTTP responses.
import type { AppDatabase } from "@sfa/db";
import type { FastifyBaseLogger } from "fastify";
import { type CurrentUser, mobileContext } from "../auth/index.ts";
import type { ProjectSettings } from "../projects/index.ts";
import {
  type PhotoRow,
  type ProjectContext,
  type RejectionFilter,
  type RejectionRow,
  type SyncStatusRow,
  type VisitCursor,
  type VisitDetail,
  type VisitFilter,
  VisitRepository,
  type VisitRow,
} from "./repository.ts";
import type { PhotoStorage, UploadUrl } from "./storage.ts";

/** Refusals of the photo routes with a machine `code` in the contract (ADR-0018). */
export type PhotoRejectionCode =
  /** No such photo of the user's accepted visit in the project: one answer for all cases. */
  | "photo_not_found"
  /** `complete` before the object is in storage (never uploaded, or the link expired). */
  | "not_uploaded"
  /** `complete` with a size other than that of the stored object. */
  | "size_mismatch"
  /** `complete` of an uploaded photo with another size or SHA-256. */
  | "conflict"
  /**
   * The file is larger than PHOTO_MAX_BYTES (ADR-0020): declared to `upload-url`, or stored and
   * found by `complete`. A response schema of its own, `PhotoTooLarge`, not a `PhotoRejected` code.
   */
  | "too_large";

export type Failure =
  | PhotoRejectionCode
  /** The project is not the user's mobile project (RFC-1: 403 stops sending, «no access»). */
  | "forbidden"
  /** No photo storage is configured (environment). */
  | "storage_unavailable";

/**
 * Largest photo file the device may upload (ADR-0020): 6–7 times a usual photo compressed on the
 * device (about 300 KB at 1600 px, RFC-1), so a normal photo always fits.
 */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;

/** Window of `GET /me/sync-status` (task 3.13): rows received within this many days. */
export const SYNC_STATUS_WINDOW_DAYS = 30;

/** Newest refusals `GET /me/sync-status` returns, at most. */
export const SYNC_STATUS_REJECTIONS_LIMIT = 100;

export interface SyncStatus extends SyncStatusRow {
  serverTime: Date;
}

/** Size and SHA-256 of the photo file, as the device computed them (`upload-url`, `complete`). */
export interface PhotoFile {
  sizeBytes: number;
  sha256: string;
}

/** `upload-url`: a link, or nothing to upload — the photo is already uploaded (ADR-0018 п. 1). */
export type UploadLink = { uploaded: true } | ({ uploaded: false } & UploadUrl);

export type Result<T> = { ok: true; value: T } | { ok: false; reason: Failure };

const fail = (reason: Failure) => ({ ok: false, reason }) as const;

export interface VisitsServiceDeps {
  appDb: AppDatabase;
  storage: PhotoStorage | undefined;
  projects: ProjectSettings;
  now: () => Date;
}

export interface UploadedPhoto {
  id: string;
  uploadedAt: Date;
  expiresAt: Date;
}

const uploaded = (row: PhotoRow): UploadedPhoto => {
  if (!row.uploadedAt || !row.expiresAt) throw new Error(`photo ${row.id}: uploaded without dates`);
  return { id: row.id, uploadedAt: row.uploadedAt, expiresAt: row.expiresAt };
};

export class VisitsService {
  private readonly deps: VisitsServiceDeps;
  private readonly visits: VisitRepository;

  constructor(deps: VisitsServiceDeps) {
    this.deps = deps;
    this.visits = new VisitRepository(deps.appDb);
  }

  /**
   * RFC-1 «Фото» step 1: a presigned PUT on the key stored with the photo, for 15 minutes; for an
   * uploaded photo no link, only `uploaded: true` (ADR-0018 п. 1: the answer of `complete` was lost).
   * With the file declared (ADR-0020) a size over PHOTO_MAX_BYTES is refused, and the link signs
   * the size: storage accepts only a file of exactly this length. Without it — the link of 1.7.
   *
   * Order: access, storage, the photo (404), already uploaded, then the size. An uploaded photo
   * answers `uploaded: true` whatever is declared: there is nothing to upload, and the stored file
   * is not replaced.
   */
  async uploadUrl(
    user: CurrentUser,
    projectId: string,
    photoId: string,
    file?: PhotoFile,
  ): Promise<Result<UploadLink>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return fail("forbidden");
    const { storage } = this.deps;
    if (!storage) return fail("storage_unavailable");
    const photo = await this.visits.findOwnPhoto(ctx, photoId, user.id);
    if (!photo) return fail("photo_not_found");
    if (photo.uploadStatus === "uploaded") return { ok: true, value: { uploaded: true } };
    if (file && file.sizeBytes > PHOTO_MAX_BYTES) return fail("too_large");
    const link = await storage.uploadUrl(photo.storageKey, this.deps.now(), file?.sizeBytes);
    return { ok: true, value: { uploaded: false, ...link } };
  }

  /**
   * RFC-1 «Фото» step 3: checks the stored object (HEAD, size), marks the photo uploaded with
   * `expires_at` by the project's retention. Repeating it with the same size and SHA-256 returns
   * the same result.
   *
   * Order of the checks: access, storage, the photo (404); an uploaded photo is a repeat (200 or
   * 409 `conflict`) without HEAD — its file passed the checks below when it was marked. Then by
   * HEAD: no object — 409 `not_uploaded`; an object over PHOTO_MAX_BYTES — deleted and 422
   * `too_large` (ADR-0020 п. 3) before the size is compared, so that a declared size other than
   * the stored one does not send the device to upload again while the large object stays; then a
   * size other than declared — 409 `size_mismatch`.
   */
  async complete(
    user: CurrentUser,
    projectId: string,
    photoId: string,
    file: PhotoFile,
    log: FastifyBaseLogger,
  ): Promise<Result<UploadedPhoto>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return fail("forbidden");
    const { storage } = this.deps;
    if (!storage) return fail("storage_unavailable");
    const photo = await this.visits.findOwnPhoto(ctx, photoId, user.id);
    if (!photo) return fail("photo_not_found");
    if (photo.uploadStatus === "uploaded") return repeated(photo, file);

    const size = await storage.objectSize(photo.storageKey);
    if (size === undefined) return fail("not_uploaded");
    if (size > PHOTO_MAX_BYTES) {
      await storage.deleteObject(photo.storageKey);
      log.warn({ photo_id: photo.id, size_bytes: size }, "visits.photo_too_large");
      return fail("too_large");
    }
    if (size !== file.sizeBytes) return fail("size_mismatch");

    const row = await this.visits.markUploaded(ctx, photo, {
      ...file,
      uploadedAt: this.deps.now(),
      retentionMonths: async (tx) => {
        // Under a share lock: a term change at the same moment waits for this upload (ADR-0086 п. 5).
        const months = await this.deps.projects.photoRetentionMonths(tx, projectId, {
          share: true,
        });
        if (months === undefined)
          throw new Error(`project ${projectId} not visible in its context`);
        return months;
      },
    });
    if (!row) {
      // A concurrent `complete` marked it first: answer as to a repeat.
      const winner = await this.visits.findOwnPhoto(ctx, photoId, user.id);
      if (winner?.uploadStatus !== "uploaded") throw new Error(`photo ${photoId} vanished`);
      return repeated(winner, file);
    }
    log.info({ photo_id: row.id, visit_id: row.visitId }, "visits.photo_uploaded");
    return { ok: true, value: uploaded(row) };
  }

  /**
   * `GET /me/sync-status` (task 3.13, RFC-1): what the server received from the user in the project
   * over the last SYNC_STATUS_WINDOW_DAYS days, by the server clock. Only the user's own rows: an
   * outbox-only token of a deactivated user reads it too (ADR-0038).
   */
  async syncStatus(user: CurrentUser, projectId: string): Promise<Result<SyncStatus>> {
    const ctx = mobileContext(user, projectId);
    if (!ctx) return fail("forbidden");
    const serverTime = this.deps.now();
    const since = new Date(serverTime.getTime() - SYNC_STATUS_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const row = await this.visits.syncStatus(ctx, user.id, since, SYNC_STATUS_REJECTIONS_LIMIT);
    return { ok: true, value: { serverTime, ...row } };
  }

  /** Visits of a project for the admin app (task 1.11); the caller checks who may see them. */
  listVisits(ctx: ProjectContext, filter: VisitFilter): Promise<VisitRow[]> {
    return this.visits.listVisits(ctx, filter);
  }

  /** One visit with answers and photos for the admin app (task 1.11). */
  getVisit(ctx: ProjectContext, visitId: string): Promise<VisitDetail | undefined> {
    return this.visits.getVisit(ctx, visitId);
  }

  /** Refused uploads of the project, newest first, for the admin journal (task 4.5). */
  listRejections(ctx: ProjectContext, filter: RejectionFilter): Promise<RejectionRow[]> {
    return this.visits.listRejections(ctx, filter);
  }
}

function repeated(photo: PhotoRow, file: PhotoFile): Result<UploadedPhoto> {
  return photo.sizeBytes === file.sizeBytes && photo.sha256 === file.sha256
    ? { ok: true, value: uploaded(photo) }
    : fail("conflict");
}

export type { VisitCursor, VisitDetail, VisitFilter, VisitRow };
