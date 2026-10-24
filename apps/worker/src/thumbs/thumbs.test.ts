// Thumbnails of photos (task 5.6, ADR-0067) against Postgres, MinIO and Valkey in containers: a job
// makes the 400 px JPEG once, checks the SHA-256 of ADR-0020, keeps its mark through a refresh of
// the visit; the mart worker queues it after `photo_completed` and the BullMQ worker runs it.
import { createHash, randomUUID } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createAppDatabase } from "@sfa/db";
import pino from "pino";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  enqueue,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type Minio, startMinio, startValkey, type Valkey } from "../../test/storage.ts";
import { processBatch } from "../marts/outbox.ts";
import { createMartWorker } from "../marts/worker.ts";
import { createPhotoFiles, type PhotoFiles } from "./files.ts";
import { thumbKey } from "./image.ts";
import { makeChatThumbnail, makeThumbnail } from "./job.ts";
import { createThumbQueue, startThumbWorker } from "./queue.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let minio: Minio;
let valkey: Valkey;
let files: PhotoFiles;
let w: World;

beforeAll(async () => {
  [db, minio, valkey] = await Promise.all([migratedDatabase(), startMinio(), startValkey()]);
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  files = createPhotoFiles(minio.config);
  w = await createWorld(db.ownerUrl, "Thumbs");
});

afterAll(async () => {
  files?.close();
  await app?.close();
  await Promise.all([minio?.stop(), valkey?.stop()]);
});

/** A camera JPEG 1600 × 800 lying on its side (EXIF orientation 6) with GPS-like metadata. */
const photoFile = () =>
  sharp({ create: { width: 1600, height: 800, channels: 3, background: "#3a7" } })
    .jpeg()
    .withMetadata({ orientation: 6, exif: { IFD0: { Copyright: "secret place" } } })
    .toBuffer();

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A visit with one uploaded photo in the marts; the file is stored unless `file` is null. */
async function photoInMarts(file: Buffer | null, storedSha?: string) {
  const visit = await addVisit(db.ownerUrl, w, {
    date: "2026-10-20",
    photos: [{ key: "shelf_photo" }],
  });
  const photo = visit.photos[0] as string;
  const [row] = await query(db.ownerUrl, "SELECT storage_key FROM photo WHERE id = $1", [photo]);
  const key = row?.storage_key as string;
  if (file) {
    await minio.client.send(
      new PutObjectCommand({ Bucket: minio.config.bucket, Key: key, Body: file }),
    );
  }
  await query(db.ownerUrl, "UPDATE photo SET sha256 = $2 WHERE id = $1", [
    photo,
    storedSha ?? (file ? sha(file) : "a".repeat(64)),
  ]);
  await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit.id, local_date: "2026-10-20" });
  await processBatch(app, w.ctx);
  return { visit: visit.id, photo, key };
}

const marks = async (photo: string) =>
  (
    await query(
      db.ownerUrl,
      "SELECT thumb_at, sha256_mismatch FROM rpt.fact_photo WHERE photo_id = $1",
      [photo],
    )
  )[0];

async function stored(key: string): Promise<Buffer | undefined> {
  try {
    const object = await minio.client.send(
      new GetObjectCommand({ Bucket: minio.config.bucket, Key: key }),
    );
    return Buffer.from(
      await (object.Body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray(),
    );
  } catch {
    return undefined;
  }
}

describe("a thumbnail job", () => {
  test("stores an upright 400 px JPEG next to the original once, without metadata", async () => {
    const { photo, key } = await photoInMarts(await photoFile());
    const job = { ...w.ctx, photoId: photo };
    expect(await makeThumbnail(app, files, job)).toEqual({
      outcome: "made",
      sha256Mismatch: false,
    });
    expect(thumbKey(key)).toBe(key.replace(/\.jpg$/, "_400.jpg"));
    const thumb = await stored(thumbKey(key));
    const meta = await sharp(thumb).metadata();
    // Turned by EXIF: 800 × 1600 upright, fitted into 400 × 400.
    expect([meta.format, meta.width, meta.height]).toEqual(["jpeg", 200, 400]);
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    const first = await marks(photo);
    expect(first?.thumb_at).toBeInstanceOf(Date);
    expect(first?.sha256_mismatch).toBe(false);

    // Again: not made again.
    await minio.client.send(
      new PutObjectCommand({ Bucket: minio.config.bucket, Key: thumbKey(key), Body: "marker" }),
    );
    expect((await makeThumbnail(app, files, job)).outcome).toBe("exists");
    expect(String(await stored(thumbKey(key)))).toBe("marker");
  });

  test("the marks stay when the visit and the photo are refreshed", async () => {
    const { visit, photo } = await photoInMarts(await photoFile(), "b".repeat(64));
    await makeThumbnail(app, files, { ...w.ctx, photoId: photo });
    const before = await marks(photo);
    expect(before?.sha256_mismatch).toBe(true);
    await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit, local_date: "2026-10-20" });
    await enqueue(db.ownerUrl, w, "photo_completed", { photo_id: photo, local_date: "2026-10-20" });
    const result = await processBatch(app, w.ctx);
    expect(result.done).toBe(2);
    expect(result.photos).toEqual([photo]);
    expect(await marks(photo)).toEqual(before);
  });

  test("a file other than the one checked at complete is marked (ADR-0020)", async () => {
    const { photo } = await photoInMarts(await photoFile(), "c".repeat(64));
    expect(await makeThumbnail(app, files, { ...w.ctx, photoId: photo })).toEqual({
      outcome: "made",
      sha256Mismatch: true,
    });
  });

  test("no original, a photo not in the marts, another project: nothing is made", async () => {
    const { photo } = await photoInMarts(null);
    expect((await makeThumbnail(app, files, { ...w.ctx, photoId: photo })).outcome).toBe(
      "file_missing",
    );
    expect((await marks(photo))?.thumb_at).toBeNull();
    const other = await createWorld(db.ownerUrl, "Other");
    expect((await makeThumbnail(app, files, { ...other.ctx, photoId: photo })).outcome).toBe(
      "not_in_marts",
    );
  });

  test("a photo deleted by retention gets no thumbnail (ADR-0086)", async () => {
    const { photo, key } = await photoInMarts(await photoFile());
    await query(db.ownerUrl, "UPDATE rpt.fact_photo SET deleted_at = now() WHERE photo_id = $1", [
      photo,
    ]);
    expect(await makeThumbnail(app, files, { ...w.ctx, photoId: photo })).toEqual({
      outcome: "deleted",
      sha256Mismatch: false,
    });
    expect(await files.get(thumbKey(key))).toBeUndefined();
    expect((await marks(photo))?.thumb_at).toBeNull();
  });
});

test("storage errors other than a missing object are thrown", async () => {
  const wrong = createPhotoFiles({ ...minio.config, bucket: "no-such-bucket" });
  try {
    await expect(wrong.get("x.jpg")).rejects.toThrow();
  } finally {
    wrong.close();
  }
});

/** A group chat of the project, made once; photos of chats are attached to it. */
let chat: string | undefined;

/** An attachment of a chat (ADR-0104): uploaded unless `uploaded` is false; the file stored. */
async function chatAttachment(
  file: Buffer | null,
  options: { kind?: "photo" | "file"; uploaded?: boolean; deleted?: boolean } = {},
) {
  if (chat === undefined) {
    chat = randomUUID();
    await query(
      db.ownerUrl,
      `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by)
       VALUES ($1, $2, $3, 'group', 'Team', $4)`,
      [chat, w.tenant, w.project, w.supervisor],
    );
  }
  const id = randomUUID();
  const kind = options.kind ?? "photo";
  const key = `${w.project}/chat/${chat}/${id}.${kind === "photo" ? "jpg" : "pdf"}`;
  await query(
    db.ownerUrl,
    `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, kind, storage_key,
       content_type, size_bytes, file_name, created_by, uploaded_at, deleted_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 1000, 'a', $8, $9, $10, now() + interval '3 months')`,
    [
      id,
      w.tenant,
      w.project,
      chat,
      kind,
      key,
      kind === "photo" ? "image/jpeg" : "application/pdf",
      w.supervisor,
      options.uploaded === false ? null : new Date(),
      options.deleted ? new Date() : null,
    ],
  );
  if (file) {
    await minio.client.send(
      new PutObjectCommand({ Bucket: minio.config.bucket, Key: key, Body: file }),
    );
  }
  return { id, key };
}

const chatThumbAt = async (id: string) =>
  (await query(db.ownerUrl, "SELECT thumb_at FROM chat_attachment WHERE id = $1", [id]))[0]
    ?.thumb_at;

describe("a thumbnail of a chat photo (ADR-0104 п. 7)", () => {
  test("stores the 400 px JPEG next to the original once and marks the attachment", async () => {
    const { id, key } = await chatAttachment(await photoFile());
    const job = { ...w.ctx, chatAttachmentId: id };
    expect(await makeChatThumbnail(app, files, job)).toBe("made");
    expect((await sharp(await stored(thumbKey(key))).metadata()).height).toBe(400);
    expect(await chatThumbAt(id)).not.toBeNull();
    expect(await makeChatThumbnail(app, files, job)).toBe("exists");
  });

  test("a file, an upload not completed, a deleted one, another project: nothing is made", async () => {
    const pdf = await chatAttachment(await photoFile(), { kind: "file" });
    const pending = await chatAttachment(await photoFile(), { uploaded: false });
    const deleted = await chatAttachment(await photoFile(), { deleted: true });
    const missing = await chatAttachment(null);
    const other = await createWorld(db.ownerUrl, "Other chats");
    const run = (id: string, ctx = w.ctx) =>
      makeChatThumbnail(app, files, { ...ctx, chatAttachmentId: id });
    expect(await run(pdf.id)).toBe("no_attachment");
    expect(await run(pending.id)).toBe("no_attachment");
    expect(await run(deleted.id)).toBe("deleted");
    expect(await run(missing.id)).toBe("file_missing");
    expect(await run(pdf.id, other.ctx)).toBe("no_attachment");
    for (const a of [pdf, pending, deleted]) expect(await stored(thumbKey(a.key))).toBeUndefined();
  });
});

describe("the queue", () => {
  test("chat_photo_uploaded → a job in Valkey → the thumbnail of the chat photo", async () => {
    const { id, key } = await chatAttachment(await photoFile());
    const silent = pino({ level: "silent" });
    const queue = createThumbQueue(valkey.url);
    const thumbs = startThumbWorker({ redisUrl: valkey.url, db: app, files, logger: silent });
    const marts = createMartWorker({ db: app, logger: silent, pollSeconds: 60, thumbs: queue });
    try {
      await thumbs.ready();
      await enqueue(db.ownerUrl, w, "chat_photo_uploaded", { attachment_id: id });
      marts.wake();
      await marts.idle();
      const end = Date.now() + 20_000;
      while ((await chatThumbAt(id)) === null) {
        if (Date.now() > end) throw new Error("no thumbnail within 20 s");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect((await sharp(await stored(thumbKey(key))).metadata()).height).toBe(400);
      const left = await query(
        db.ownerUrl,
        "SELECT count(*)::int AS n FROM rpt_outbox WHERE kind = 'chat_photo_uploaded'",
      );
      expect(left[0]?.n).toBe(0);
    } finally {
      await marts.stop();
      await thumbs.close();
      await queue.close();
    }
  });

  test("photo_completed → a job in Valkey → the thumbnail, also when the event repeats", async () => {
    const { photo, key } = await photoInMarts(await photoFile());
    const replaced = await photoInMarts(await photoFile(), "d".repeat(64));
    const missing = await photoInMarts(null);
    const silent = pino({ level: "silent" });
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "warn" },
      { write: (l: string) => void lines.push(JSON.parse(l)) },
    );
    const captured: string[] = [];
    const queue = createThumbQueue(valkey.url);
    const thumbs = startThumbWorker({
      redisUrl: valkey.url,
      db: app,
      files,
      logger,
      errors: {
        captureJobError: (_e, tags) => void captured.push(tags.job),
        close: async () => {},
      },
    });
    const marts = createMartWorker({ db: app, logger: silent, pollSeconds: 60, thumbs: queue });
    try {
      await thumbs.ready();
      for (const id of [photo, photo, replaced.photo, missing.photo]) {
        await enqueue(db.ownerUrl, w, "photo_completed", {
          photo_id: id,
          local_date: "2026-10-20",
        });
      }
      marts.wake();
      await marts.idle();
      const end = Date.now() + 20_000;
      while ((await marks(photo))?.thumb_at === null) {
        if (Date.now() > end) throw new Error("no thumbnail within 20 s");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect((await sharp(await stored(thumbKey(key))).metadata()).height).toBe(400);
      while (lines.length < 2) {
        if (Date.now() > end) throw new Error("no log lines within 20 s");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      expect(lines.map((l) => [l.msg, l.photo]).sort()).toEqual(
        [
          ["thumbs: no original in storage", missing.photo],
          ["thumbs: the stored file differs from its SHA-256", replaced.photo],
        ].sort(),
      );
      expect(captured).toEqual(["thumbs.sha256"]);
    } finally {
      await marts.stop();
      await thumbs.close();
      await queue.close();
    }
  });

  test("Valkey down: the marts are written, the failure goes to the log and Sentry", async () => {
    const { photo } = await photoInMarts(await photoFile());
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "error" },
      { write: (l: string) => void lines.push(JSON.parse(l)) },
    );
    const captured: string[] = [];
    // A real queue on a port nobody listens on: it gives up within its timeout, not never.
    const queue = createThumbQueue("redis://127.0.0.1:1", 1_000);
    const marts = createMartWorker({
      db: app,
      logger,
      errors: {
        captureJobError: (_e, tags) => void captured.push(tags.job),
        close: async () => {},
      },
      pollSeconds: 60,
      thumbs: queue,
    });
    await enqueue(db.ownerUrl, w, "photo_completed", { photo_id: photo, local_date: "2026-10-20" });
    const started = Date.now();
    marts.wake();
    await marts.idle();
    expect(Date.now() - started).toBeLessThan(5_000);
    await marts.stop();
    await queue.close();
    expect(captured).toEqual(["thumbs.queue"]);
    expect(lines).toEqual([
      expect.objectContaining({
        msg: "thumbs: cannot queue thumbnails",
        photos: 1,
        code: expect.any(String),
      }),
    ]);
    const left = await query(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM rpt_outbox WHERE project_id = $1",
      [w.project],
    );
    expect(left[0]?.n).toBe(0);
  });

  test("a failing job is retried, the last failure goes to the log and Sentry", async () => {
    const { photo } = await photoInMarts(await photoFile());
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "warn" },
      { write: (line: string) => void lines.push(JSON.parse(line)) },
    );
    const captured: string[] = [];
    const broken: PhotoFiles = {
      get: () => Promise.reject(Object.assign(new Error("storage down"), { code: "EAI_AGAIN" })),
      put: files.put,
      stream: files.stream,
      upload: files.upload,
      remove: files.remove,
      close: () => {},
    };
    const queue = createThumbQueue(valkey.url);
    const thumbs = startThumbWorker({
      redisUrl: valkey.url,
      db: app,
      files: broken,
      logger,
      errors: {
        captureJobError: (_e, tags) => void captured.push(tags.job),
        close: async () => {},
      },
    });
    try {
      await thumbs.ready();
      // One attempt and no backoff: the job's own options decide, as in production.
      const { Queue } = await import("bullmq");
      const { Redis } = await import("ioredis");
      const connection = new Redis(valkey.url, { maxRetriesPerRequest: null });
      const raw = new Queue("thumbs", { connection });
      await raw.add("thumb", { ...w.ctx, photoId: photo }, { attempts: 2, removeOnFail: true });
      const end = Date.now() + 20_000;
      while (captured.length === 0) {
        if (Date.now() > end) throw new Error("the job did not fail within 20 s");
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      await raw.close();
      connection.disconnect();
      expect(captured).toEqual(["thumbs"]);
      expect(lines.map((l) => l.msg)).toEqual([
        "thumbs: job failed, retry later",
        "thumbs: job failed, the photo report shows the original",
      ]);
      expect(lines[1]).toMatchObject({ photo, code: "EAI_AGAIN" });
      expect((await marks(photo))?.thumb_at).toBeNull();
    } finally {
      await thumbs.close();
      await queue.close();
    }
  });
});
