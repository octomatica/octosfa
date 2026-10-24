// One recognition job (RFC-6 «Архитектура» п. 2, ADR-0113 п. 6–7): read the queued row, fetch the
// photos from storage, call the provider (or poll its pending job), check the answer against the
// contract, match its brands to the request and store the result. Every write is conditional on
// the row still being queued, so a repeated or late job changes nothing.
import {
  normalizeRecognition,
  parseRecognitionResponse,
  type RecognitionRequest,
  type SkippedPhoto,
} from "@sfa/config";
import { type AppDatabase, sql } from "@sfa/db";
import type { ProjectContext } from "../marts/outbox.ts";
import type { PhotoFiles } from "../thumbs/files.ts";
import {
  InvalidRecognitionResponse,
  type RecognitionImage,
  type RecognitionOutcome,
  RecognitionProviderError,
  type ShelfRecognitionProvider,
} from "./provider.ts";

/** What a job carries: ids only. */
export interface RecognitionJob extends ProjectContext {
  recognitionId: string;
}

/** Codes of `shelf_recognition.error`. */
export type RecognitionFailure = "provider_error" | "invalid_response" | "rejected" | "timeout";

/** A provider call gives up after this long (the photos of a question go in one call). */
export const CALL_TIMEOUT_MS = 120_000;
/**
 * Calls a row may make in all, whoever runs it: Valkey losing a job, or a crash before the row is
 * marked, gives the job fresh BullMQ attempts, but never more paid calls than this.
 */
export const MAX_SEND_ATTEMPTS = 5;
/** A pending job of an asynchronous provider is given up this long after the row was queued. */
export const PENDING_TIMEOUT_MS = 24 * 60 * 60_000;

export interface RecognitionDeps {
  db: AppDatabase;
  files: Pick<PhotoFiles, "get">;
  provider: ShelfRecognitionProvider;
  callTimeoutMs?: number | undefined;
  pendingTimeoutMs?: number | undefined;
}

export type RecognitionJobResult =
  /**
   * The row is counted (`ok`, `partial`, `bad_photo`), `failed` (pending timeout, out of calls, an
   * asynchronous answer off the contract) or `over_limit` (recognition switched off meanwhile).
   */
  | { outcome: "finished"; status: "ok" | "partial" | "bad_photo" | "failed" | "over_limit" }
  /** The provider took the job: ask again after this many seconds. */
  | { outcome: "pending"; retryAfterSeconds: number }
  /** The row is not queued (done before, or gone): nothing to do. */
  | { outcome: "skipped" };

type Row = {
  status: string;
  local_date: string;
  request: RecognitionRequest;
  skipped_photos: SkippedPhoto[];
  provider_ticket: string | null;
  attempts: number;
  photo_limit: number;
  expired: boolean;
};

export async function runRecognition(
  deps: RecognitionDeps,
  job: RecognitionJob,
): Promise<RecognitionJobResult> {
  const context = { tenantId: job.tenantId, projectId: job.projectId };
  const pendingMs = deps.pendingTimeoutMs ?? PENDING_TIMEOUT_MS;
  const [row] = await deps.db.withContext(
    context,
    async (tx) =>
      (
        await tx.execute<Row>(sql`
          SELECT s.status, s.local_date::text AS local_date, s.request, s.skipped_photos,
                 s.provider_ticket, s.attempts,
                 p.recognition_monthly_photo_limit AS photo_limit,
                 s.created_at < now() - make_interval(secs => ${pendingMs / 1000}::float8) AS expired
            FROM shelf_recognition s
            JOIN project p ON p.id = s.project_id
           WHERE s.id = ${job.recognitionId}`)
      ).rows,
    { accessMode: "read only" },
  );
  if (row === undefined || row.status !== "queued") return { outcome: "skipped" };
  const signal = AbortSignal.timeout(deps.callTimeoutMs ?? CALL_TIMEOUT_MS);

  if (row.provider_ticket !== null) {
    if (row.expired) {
      await markFailed(deps.db, job, "timeout");
      return { outcome: "finished", status: "failed" };
    }
    if (!deps.provider.poll) {
      throw new RecognitionProviderError("the provider cannot poll", { retryable: false });
    }
    const outcome = await deps.provider.poll(row.provider_ticket, signal);
    // The request that was sent: its photos are those of the row less the files found missing.
    const missing = new Set(
      row.skipped_photos.filter((s) => s.issue === "file_missing").map((s) => s.photo_id),
    );
    const sent = {
      ...row.request,
      photos: row.request.photos.filter((p) => !missing.has(p.photo_id)),
    };
    return settle(deps, job, sent, row.skipped_photos, outcome, true);
  }

  // Switched off after the row was queued (the client withdrew its consent): nothing is sent.
  if (row.photo_limit === 0) {
    await markOverLimit(deps.db, job);
    return { outcome: "finished", status: "over_limit" };
  }
  if (row.attempts >= MAX_SEND_ATTEMPTS) {
    await markFailed(deps.db, job, "provider_error");
    return { outcome: "finished", status: "failed" };
  }
  const { images, skipped } = await readImages(deps, context, row);
  const sent: RecognitionRequest = {
    ...row.request,
    photos: row.request.photos.filter((p) => images.some((i) => i.photoId === p.photo_id)),
  };
  if (images.length === 0) {
    // No file left in storage: nothing to send, nothing charged.
    const { result } = normalizeRecognition(
      sent,
      { status: "bad_photo", brands: [], other_facings: 0, photos: [], model: "none" },
      skipped,
    );
    await finish(deps.db, job, {
      status: "bad_photo",
      result,
      skipped,
      charged: 0,
      provider: null,
      model: null,
      promptVersion: null,
    });
    return { outcome: "finished", status: "bad_photo" };
  }
  // The attempt is counted before the call: a crash in the middle of it still shows.
  await deps.db.withContext(context, async (tx) => {
    await tx.execute(sql`
      UPDATE shelf_recognition
         SET attempts = attempts + 1, charged_photos = ${images.length},
             skipped_photos = ${JSON.stringify(skipped)}::jsonb, provider = ${deps.provider.name},
             updated_at = now()
       WHERE id = ${job.recognitionId} AND status = 'queued'`);
  });
  const outcome = await deps.provider.recognize(sent, images, signal);
  return settle(deps, job, sent, skipped, outcome);
}

/** Photos of the request from storage; a deleted or missing file becomes `file_missing`. */
async function readImages(deps: RecognitionDeps, context: ProjectContext, row: Row) {
  const ids = row.request.photos.map((p) => p.photo_id);
  const keys = await deps.db.withContext(
    context,
    async (tx) =>
      (
        await tx.execute<{ id: string; storage_key: string }>(sql`
          SELECT id::text AS id, storage_key FROM photo
           WHERE local_date = ${row.local_date}::date AND deleted_at IS NULL
             AND id = ANY(${`{${ids.join(",")}}`}::uuid[])`)
      ).rows,
    { accessMode: "read only" },
  );
  const keyOf = new Map(keys.map((k) => [k.id, k.storage_key]));
  const images: RecognitionImage[] = [];
  // Missing files are looked for again on every attempt; the planner's reasons stay.
  const skipped = row.skipped_photos.filter((s) => s.issue !== "file_missing");
  for (const id of ids) {
    const key = keyOf.get(id);
    const bytes = key === undefined ? undefined : await deps.files.get(key);
    if (bytes === undefined) skipped.push({ photo_id: id, issue: "file_missing" });
    else images.push({ photoId: id, contentType: "image/jpeg", bytes });
  }
  return { images, skipped };
}

async function settle(
  deps: RecognitionDeps,
  job: RecognitionJob,
  sent: RecognitionRequest,
  skipped: SkippedPhoto[],
  outcome: RecognitionOutcome,
  polled = false,
): Promise<RecognitionJobResult> {
  const context = { tenantId: job.tenantId, projectId: job.projectId };
  if (outcome.state === "pending") {
    const seconds = Math.max(1, Math.round(outcome.retryAfterSeconds));
    await deps.db.withContext(context, async (tx) => {
      await tx.execute(sql`
        UPDATE shelf_recognition
           SET provider_ticket = ${outcome.ticket},
               poll_after = now() + make_interval(secs => ${seconds}::int),
               provider = ${deps.provider.name}, updated_at = now()
         WHERE id = ${job.recognitionId} AND status = 'queued'`);
    });
    return { outcome: "pending", retryAfterSeconds: seconds };
  }
  const parsed = parseRecognitionResponse(outcome.response);
  if (!parsed.ok) {
    // Polling the same ticket again gives the same answer: the question fails now.
    if (polled) {
      await markFailed(deps.db, job, "invalid_response");
      return { outcome: "finished", status: "failed" };
    }
    throw new InvalidRecognitionResponse(parsed.issues);
  }
  const { status, result } = normalizeRecognition(sent, parsed.response, skipped);
  await finish(deps.db, job, {
    status,
    result,
    skipped,
    charged: sent.photos.length,
    provider: deps.provider.name,
    model: parsed.response.model,
    promptVersion: parsed.response.prompt_version ?? null,
  });
  return { outcome: "finished", status };
}

async function finish(
  db: AppDatabase,
  job: RecognitionJob,
  done: {
    status: "ok" | "partial" | "bad_photo";
    result: unknown;
    skipped: SkippedPhoto[];
    charged: number;
    provider: string | null;
    model: string | null;
    promptVersion: string | null;
  },
) {
  await db.withContext({ tenantId: job.tenantId, projectId: job.projectId }, async (tx) => {
    await tx.execute(sql`
      UPDATE shelf_recognition
         SET status = ${done.status}, result = ${JSON.stringify(done.result)}::jsonb,
             skipped_photos = ${JSON.stringify(done.skipped)}::jsonb,
             charged_photos = ${done.charged}, provider = ${done.provider}, model = ${done.model},
             prompt_version = ${done.promptVersion}, provider_ticket = NULL, poll_after = NULL,
             updated_at = now(), finished_at = now()
       WHERE id = ${job.recognitionId} AND status = 'queued'`);
  });
}

/** The question is given up: its photos stay charged, the report counts it «без результата». */
export async function markFailed(db: AppDatabase, job: RecognitionJob, code: RecognitionFailure) {
  await db.withContext({ tenantId: job.tenantId, projectId: job.projectId }, async (tx) => {
    await tx.execute(sql`
      UPDATE shelf_recognition
         SET status = 'failed', error = ${code}, provider_ticket = NULL, poll_after = NULL,
             updated_at = now(), finished_at = now()
       WHERE id = ${job.recognitionId} AND status = 'queued'`);
  });
}

/** Recognition was switched off (limit 0) before the photos went: nothing sent, nothing charged. */
async function markOverLimit(db: AppDatabase, job: RecognitionJob) {
  await db.withContext({ tenantId: job.tenantId, projectId: job.projectId }, async (tx) => {
    await tx.execute(sql`
      UPDATE shelf_recognition
         SET status = 'over_limit', charged_photos = 0, updated_at = now(), finished_at = now()
       WHERE id = ${job.recognitionId} AND status = 'queued'`);
  });
}

/** Code of the failure an error stands for when the job gives up on it. */
export function failureCode(err: unknown): RecognitionFailure {
  if (err instanceof InvalidRecognitionResponse) return "invalid_response";
  if (err instanceof RecognitionProviderError && !err.retryable) return "rejected";
  return "provider_error";
}
