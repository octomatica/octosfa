// Retention (task 7.4, S7-3, ADR-0086) against Postgres and MinIO in containers: files past their
// term are deleted with their thumbnails, rows stay marked and the marts keep counting them; a repeat
// after a failure deletes nothing more; another project is not touched; service rows go by Г2;
// messages and files of the messenger go by their own terms (task M.6, C-8); push tokens after 60
// days without a save (task P.3); points of the location log past the term of their project (task
// L.4, G-7).
import { randomUUID } from "node:crypto";
import { HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { createAppDatabase } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import {
  addTask,
  addVisit,
  createWorld,
  enqueue,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type Minio, startMinio } from "../../test/storage.ts";
import { processBatch } from "../marts/outbox.ts";
import { createPhotoFiles, type PhotoFiles } from "../thumbs/files.ts";
import { thumbKey } from "../thumbs/image.ts";
import { LOCATION_BATCH, runRetention, startRetention } from "./retention.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let minio: Minio;
let files: PhotoFiles;
let a: World;
let b: World;

const NOW = new Date("2026-11-01T12:00:00Z");
const PAST = "2026-11-01 11:00+00";
const FUTURE = "2026-11-15 12:00+00";

const lines: Record<string, unknown>[] = [];
const logger = pino(
  { level: "info" },
  { write: (line: string) => void lines.push(JSON.parse(line)) },
);

beforeAll(async () => {
  [db, minio] = await Promise.all([migratedDatabase(), startMinio()]);
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  files = createPhotoFiles(minio.config);
  a = await createWorld(db.ownerUrl, "Retention A");
  b = await createWorld(db.ownerUrl, "Retention B");
});

afterAll(async () => {
  files?.close();
  await app?.close();
  await minio?.stop();
});

const put = (key: string) =>
  minio.client.send(
    new PutObjectCommand({ Bucket: minio.config.bucket, Key: key, Body: Buffer.from("jpeg") }),
  );

const stored = async (key: string) => {
  try {
    await minio.client.send(new HeadObjectCommand({ Bucket: minio.config.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
};

/** A visit of `w` with uploaded photos, their files and thumbnails stored, in the marts. */
async function visitWithPhotos(w: World, expires: string[]) {
  const visit = await addVisit(db.ownerUrl, w, {
    date: "2026-10-20",
    photos: expires.map(() => ({ key: "shelf_photo" })),
  });
  // One statement and parallel uploads: a batch test stores hundreds of files.
  const rows = await query<{ id: string; storage_key: string }>(
    db.ownerUrl,
    `UPDATE photo p SET expires_at = e.expires
       FROM unnest($1::uuid[], $2::timestamptz[]) AS e(id, expires)
      WHERE p.id = e.id
      RETURNING p.id, p.storage_key`,
    [visit.photos, expires],
  );
  const keys = new Map(rows.map((r) => [r.id, r.storage_key]));
  const photos = visit.photos.map((id) => ({ id, key: keys.get(id) as string }));
  await Promise.all(photos.flatMap((p) => [put(p.key), put(thumbKey(p.key))]));
  await enqueue(db.ownerUrl, w, "visit_accepted", { visit_id: visit.id, local_date: "2026-10-20" });
  await processBatch(app, w.ctx);
  return photos;
}

const photoRow = async (id: string) =>
  (await query(db.ownerUrl, "SELECT deleted_at FROM photo WHERE id = $1", [id]))[0];
const factRow = async (id: string) =>
  (await query(db.ownerUrl, "SELECT deleted_at FROM rpt.fact_photo WHERE photo_id = $1", [id]))[0];

describe("photos past their term", () => {
  test("files and thumbnails go, rows stay marked in the working table and the marts", async () => {
    const [due, kept] = await visitWithPhotos(a, [PAST, FUTURE]);
    const [other] = await visitWithPhotos(b, [FUTURE]);
    if (!due || !kept || !other) throw new Error("no photos");

    const result = await runRetention({ db: app, files, logger, now: () => NOW });

    expect(result.photos).toBe(1);
    expect(await stored(due.key)).toBe(false);
    expect(await stored(thumbKey(due.key))).toBe(false);
    expect((await photoRow(due.id))?.deleted_at).toEqual(NOW);
    // The fact row stays: counts of reports do not change (RFC-5 «Хранение»).
    expect((await factRow(due.id))?.deleted_at).toEqual(NOW);
    for (const p of [kept, other]) {
      expect(await stored(p.key)).toBe(true);
      expect(await stored(thumbKey(p.key))).toBe(true);
      expect((await photoRow(p.id))?.deleted_at).toBeNull();
      expect((await factRow(p.id))?.deleted_at).toBeNull();
    }
    // A later refresh of the visit keeps the mark.
    const [fact] = await query(
      db.ownerUrl,
      "SELECT visit_id FROM rpt.fact_photo WHERE photo_id = $1",
      [due.id],
    );
    await enqueue(db.ownerUrl, a, "visit_accepted", {
      visit_id: fact?.visit_id,
      local_date: "2026-10-20",
    });
    await processBatch(app, a.ctx);
    expect((await factRow(due.id))?.deleted_at).toEqual(NOW);

    // Nothing more is due: a repeat changes nothing.
    expect((await runRetention({ db: app, files, logger, now: () => NOW })).photos).toBe(0);
  });

  test("a storage failure leaves the rows due; the repeat deletes them; others go on", async () => {
    const [due] = await visitWithPhotos(a, [PAST]);
    const [otherDue] = await visitWithPhotos(b, [PAST]);
    if (!due || !otherDue) throw new Error("no photo");
    // Only the files of project A fail.
    const broken: PhotoFiles = {
      ...files,
      remove: (keys) =>
        keys.includes(due.key)
          ? Promise.reject(Object.assign(new Error("storage down"), { code: "EAI_AGAIN" }))
          : files.remove(keys),
    };
    const captured: string[] = [];
    const failed = await runRetention({
      db: app,
      files: broken,
      logger,
      errors: {
        captureJobError: (_e, tags) => void captured.push(tags.job),
        close: async () => {},
      },
      now: () => NOW,
    });
    expect(failed.failed).toBe(1);
    expect(captured).toEqual(["retention"]);
    expect(lines).toContainEqual(
      expect.objectContaining({ msg: "retention: project failed", code: "EAI_AGAIN" }),
    );
    expect((await photoRow(due.id))?.deleted_at).toBeNull();
    expect(await stored(due.key)).toBe(true);
    // Project B is not held up by the failure of A.
    expect(failed.photos).toBe(1);
    expect((await photoRow(otherDue.id))?.deleted_at).toEqual(NOW);
    expect(await stored(otherDue.key)).toBe(false);

    const repeat = await runRetention({ db: app, files, logger, now: () => NOW });
    expect(repeat).toMatchObject({ photos: 1, failed: 0 });
    expect((await photoRow(due.id))?.deleted_at).toEqual(NOW);
    expect(await stored(due.key)).toBe(false);
  });

  test("files already gone (a crash after deleting them) are marked without an error", async () => {
    const [due] = await visitWithPhotos(a, [PAST]);
    if (!due) throw new Error("no photo");
    await files.remove([due.key, thumbKey(due.key)]);
    const result = await runRetention({ db: app, files, logger, now: () => NOW });
    expect(result).toMatchObject({ photos: 1, failed: 0 });
    expect((await photoRow(due.id))?.deleted_at).toEqual(NOW);
  });

  test("more photos than a batch are all deleted", async () => {
    const expires = Array.from({ length: 205 }, () => PAST);
    const photos = await visitWithPhotos(b, expires);
    const result = await runRetention({ db: app, files, logger, now: () => NOW });
    expect(result.photos).toBe(205);
    const [left] = await query(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM photo WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL",
      [photos.map((p) => p.id)],
    );
    expect(left?.n).toBe(0);
    // Hundreds of files and rows: the CI runner needs more than the default 30 s.
  }, 120_000);

  test("without photo storage nothing is deleted", async () => {
    const [due] = await visitWithPhotos(a, [PAST]);
    if (!due) throw new Error("no photo");
    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(result.photos).toBe(0);
    expect((await photoRow(due.id))?.deleted_at).toBeNull();
    await runRetention({ db: app, files, logger, now: () => NOW });
  });
});

describe("example photos of tasks", () => {
  test("past their term the file goes and the task is marked and synchronised again", async () => {
    const task = await addTask(db.ownerUrl, a, "2026-10-01 09:00", "2026-10-30");
    const kept = await addTask(db.ownerUrl, a, "2026-10-01 09:00", "2026-10-30");
    const keys: Record<string, string> = {};
    for (const [id, expires] of [
      [task, PAST],
      [kept, FUTURE],
    ] as const) {
      keys[id] = `${a.project}/tasks/${id}/example.jpg`;
      await query(
        db.ownerUrl,
        `UPDATE visit_task SET example_photo_id = $2, example_photo_storage_key = $3,
                example_photo_size_bytes = 10, example_photo_sha256 = $4,
                example_photo_uploaded_at = '2026-10-01 10:00+00', example_photo_expires_at = $5
          WHERE id = $1`,
        [id, randomUUID(), keys[id], "b".repeat(64), expires],
      );
      await put(keys[id] as string);
    }
    const seq = async (id: string) =>
      (await query(db.ownerUrl, "SELECT change_seq FROM visit_task WHERE id = $1", [id]))[0]
        ?.change_seq as string;
    const before = await seq(task);

    const result = await runRetention({ db: app, files, logger, now: () => NOW });

    expect(result.examples).toBe(1);
    expect(await stored(keys[task] as string)).toBe(false);
    expect(await stored(keys[kept] as string)).toBe(true);
    const [row] = await query(
      db.ownerUrl,
      "SELECT example_photo_deleted_at FROM visit_task WHERE id = $1",
      [task],
    );
    expect(row?.example_photo_deleted_at).toEqual(NOW);
    expect(BigInt(await seq(task))).toBeGreaterThan(BigInt(before));
  });
});

describe("the messenger (task M.6, C-8)", () => {
  /** A group of `w` with messages of the admin; files under `{project}/chat/`. */
  async function chatWith(
    w: World,
    messages: { expires: string; files?: { kind: "photo" | "file"; expires: string }[] }[],
  ) {
    const chat = randomUUID();
    await query(
      db.ownerUrl,
      `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by, last_seq, created_at)
       VALUES ($1, $2, $3, 'group', 'Team', $4, $5, '2026-01-01 10:00+00')`,
      [chat, w.tenant, w.project, w.admin, messages.length],
    );
    const out: { id: string; files: { id: string; key: string; kind: string }[] }[] = [];
    for (const [i, m] of messages.entries()) {
      const id = randomUUID();
      await query(
        db.ownerUrl,
        `INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text,
                                   entity_kind, entity_id, created_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Hello', 'outlet', $7, '2026-01-01 10:00+00', $8)`,
        [id, w.tenant, w.project, chat, i + 1, w.admin, w.outlet, m.expires],
      );
      const files = [];
      for (const [position, f] of (m.files ?? []).entries()) {
        const fileId = randomUUID();
        const key = `${w.project}/chat/${chat}/${fileId}.${f.kind === "photo" ? "jpg" : "pdf"}`;
        await query(
          db.ownerUrl,
          `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position,
                                        kind, storage_key, content_type, size_bytes, file_name,
                                        created_at, uploaded_at, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'image/jpeg', 10, 'a.jpg',
                   '2026-01-01 09:00+00', '2026-01-01 09:01+00', $9)`,
          [fileId, w.tenant, w.project, chat, id, position, f.kind, key, f.expires],
        );
        await put(key);
        if (f.kind === "photo") await put(thumbKey(key));
        files.push({ id: fileId, key, kind: f.kind });
      }
      out.push({ id, files });
    }
    return out;
  }

  const messageRow = async (id: string) =>
    (
      await query(
        db.ownerUrl,
        "SELECT text, entity_kind, deleted_at FROM chat_message WHERE id = $1",
        [id],
      )
    )[0];
  const fileRow = async (id: string) =>
    (await query(db.ownerUrl, "SELECT deleted_at FROM chat_attachment WHERE id = $1", [id]))[0];

  test("a photo past its term goes with its thumbnail; the message keeps its text (C-8)", async () => {
    const [m] = await chatWith(a, [
      {
        expires: FUTURE,
        files: [
          { kind: "photo", expires: PAST },
          { kind: "file", expires: PAST },
          { kind: "photo", expires: FUTURE },
        ],
      },
    ]);
    const [other] = await chatWith(b, [
      { expires: FUTURE, files: [{ kind: "photo", expires: FUTURE }] },
    ]);
    if (!m || !other) throw new Error("no message");
    const [photo, file, kept] = m.files;
    if (!photo || !file || !kept) throw new Error("no files");

    const result = await runRetention({ db: app, files, logger, now: () => NOW });

    expect(result).toMatchObject({ chatFiles: 2, messages: 0, failed: 0 });
    expect(await stored(photo.key)).toBe(false);
    expect(await stored(thumbKey(photo.key))).toBe(false);
    expect(await stored(file.key)).toBe(false);
    expect((await fileRow(photo.id))?.deleted_at).toEqual(NOW);
    expect((await fileRow(file.id))?.deleted_at).toEqual(NOW);
    expect(await messageRow(m.id)).toMatchObject({ text: "Hello", deleted_at: null });
    for (const f of [kept, ...other.files]) {
      expect(await stored(f.key)).toBe(true);
      expect((await fileRow(f.id))?.deleted_at).toBeNull();
    }
    expect((await runRetention({ db: app, files, logger, now: () => NOW })).chatFiles).toBe(0);
  });

  test("a message past its term loses its text and card, its files go in the same run", async () => {
    const [due, kept] = await chatWith(a, [
      { expires: PAST, files: [{ kind: "photo", expires: FUTURE }] },
      { expires: FUTURE },
    ]);
    const [other] = await chatWith(b, [{ expires: FUTURE }]);
    if (!due || !kept || !other) throw new Error("no message");
    const [photo] = due.files;
    if (!photo) throw new Error("no file");

    const result = await runRetention({ db: app, files, logger, now: () => NOW });

    expect(result).toMatchObject({ messages: 1, chatFiles: 1, failed: 0 });
    expect(await messageRow(due.id)).toEqual({ text: "", entity_kind: null, deleted_at: NOW });
    expect((await fileRow(photo.id))?.deleted_at).toEqual(NOW);
    expect(await stored(photo.key)).toBe(false);
    expect(await messageRow(kept.id)).toMatchObject({ text: "Hello", deleted_at: null });
    expect(await messageRow(other.id)).toMatchObject({ text: "Hello", deleted_at: null });
  });

  test("more messages than a batch are all cleared", async () => {
    const many = await chatWith(
      b,
      Array.from({ length: 1005 }, () => ({ expires: PAST })),
    );
    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(result.messages).toBe(1005);
    const [left] = await query(
      db.ownerUrl,
      "SELECT count(*)::int AS n FROM chat_message WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL",
      [many.map((m) => m.id)],
    );
    expect(left?.n).toBe(0);
  }, 120_000);

  test("an attachment never sent goes by its own term", async () => {
    const [m] = await chatWith(a, [{ expires: FUTURE, files: [{ kind: "file", expires: PAST }] }]);
    const [file] = m?.files ?? [];
    if (!file) throw new Error("no file");
    // Detached from its message: an upload whose message was never sent (ADR-0101 п. 6).
    await query(
      db.ownerUrl,
      "UPDATE chat_attachment SET message_id = NULL, position = NULL WHERE id = $1",
      [file.id],
    );
    const result = await runRetention({ db: app, files, logger, now: () => NOW });
    expect(result).toMatchObject({ chatFiles: 1, failed: 0 });
    expect(await stored(file.key)).toBe(false);
    expect((await fileRow(file.id))?.deleted_at).toEqual(NOW);
  });

  test("a storage failure leaves the files due and unmarked; the repeat deletes them", async () => {
    const [m] = await chatWith(a, [{ expires: FUTURE, files: [{ kind: "photo", expires: PAST }] }]);
    const [photo] = m?.files ?? [];
    if (!photo) throw new Error("no file");
    const broken: PhotoFiles = {
      ...files,
      remove: () => Promise.reject(Object.assign(new Error("storage down"), { code: "EAI_AGAIN" })),
    };
    const failed = await runRetention({ db: app, files: broken, logger, now: () => NOW });
    expect(failed.failed).toBeGreaterThan(0);
    expect((await fileRow(photo.id))?.deleted_at).toBeNull();
    expect(await stored(photo.key)).toBe(true);
    const repeat = await runRetention({ db: app, files, logger, now: () => NOW });
    expect(repeat).toMatchObject({ chatFiles: 1, failed: 0 });
    expect((await fileRow(photo.id))?.deleted_at).toEqual(NOW);
    expect(await stored(thumbKey(photo.key))).toBe(false);
  });

  test("without photo storage messages are cleared, files wait for it", async () => {
    const [due] = await chatWith(a, [{ expires: PAST, files: [{ kind: "file", expires: PAST }] }]);
    const [file] = due?.files ?? [];
    if (!due || !file) throw new Error("no message");
    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(result).toMatchObject({ messages: 1, chatFiles: 0 });
    expect((await fileRow(file.id))?.deleted_at).toBeNull();
    expect(await stored(file.key)).toBe(true);
    expect((await runRetention({ db: app, files, logger, now: () => NOW })).chatFiles).toBe(1);
    expect(await stored(file.key)).toBe(false);
  });
});

describe("service rows (Г2)", () => {
  test("exports 30 days after their file, rejections after 12 months; others stay", async () => {
    const exportRow = (w: World, expires: string) =>
      query(
        db.ownerUrl,
        `INSERT INTO report_export (tenant_id, project_id, created_by, kind, title, job, created_at,
                                    expires_at)
         VALUES ($1, $2, $3, 'zip', 'Photos', '{}', $4::timestamptz - interval '7 days', $4)
         RETURNING id`,
        [w.tenant, w.project, w.admin, expires],
      );
    const rejection = (w: World, at: string) =>
      query(
        db.ownerUrl,
        `INSERT INTO visit_rejection (tenant_id, project_id, user_id, visit_id, status_code, code,
                                      received_at)
         VALUES ($1, $2, $3, $4, 422, 'invalid_answers', $5) RETURNING id`,
        [w.tenant, w.project, w.worker, randomUUID(), at],
      );
    const [oldExport] = await exportRow(a, "2026-09-30 12:00+00");
    const [freshExport] = await exportRow(a, "2026-10-03 12:00+00");
    const [oldRejection] = await rejection(a, "2025-10-31 12:00+00");
    const [freshRejection] = await rejection(a, "2025-11-02 12:00+00");
    const [otherExport] = await exportRow(b, "2026-10-03 12:00+00");

    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });

    expect(result).toMatchObject({ exports: 1, rejections: 1, failed: 0 });
    const ids = async (table: string) =>
      (await query(db.ownerUrl, `SELECT id FROM ${table}`)).map((r) => r.id);
    const exports = await ids("report_export");
    expect(exports).not.toContain(oldExport?.id);
    expect(exports).toEqual(expect.arrayContaining([freshExport?.id, otherExport?.id]));
    const rejections = await ids("visit_rejection");
    expect(rejections).not.toContain(oldRejection?.id);
    expect(rejections).toContain(freshRejection?.id);
  });
});

describe("push tokens (ADR-0116 п. 3)", () => {
  test("a token the app has not saved for 60 days is cleared, a fresh one stays", async () => {
    const device = (w: World, age: string) =>
      query(
        db.ownerUrl,
        `INSERT INTO device (user_id, client_device_id, model, os_version, app_version, push_token,
                             push_platform, push_locale, push_token_updated_at)
         VALUES ($1, $2, 'Pixel', 'Android 15', '1.3.0', $2, 'android', 'en', now() - $3::interval)
         RETURNING id`,
        [w.worker, `token-${randomUUID()}`, age],
      );
    const [old] = await device(a, "61 days");
    const [fresh] = await device(b, "59 days");

    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });

    expect(result).toMatchObject({ pushTokens: 1, failed: 0 });
    const token = async (id: unknown) =>
      (await query(db.ownerUrl, "SELECT push_token FROM device WHERE id = $1", [id]))[0]
        ?.push_token;
    expect(await token(old?.id)).toBeNull();
    expect(await token(fresh?.id)).toMatch(/^token-/);
  });
});

describe("location log (task L.4, G-7)", () => {
  const point = (w: World, measuredAt: string, visitId: string | null = null) =>
    query<{ id: string }>(
      db.ownerUrl,
      `INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m,
                                   measured_at, clock_skew_ms, visit_id)
       VALUES ($1, $2, $3, $4, 'day_map', 52.23, 21.01, 10, $5, 0, $6) RETURNING id`,
      [randomUUID(), w.tenant, w.project, w.worker, measuredAt, visitId],
    ).then((rows) => rows[0]?.id as string);
  const left = async (w: World) =>
    (
      await query<{ id: string }>(
        db.ownerUrl,
        "SELECT id FROM location_point WHERE project_id = $1 ORDER BY measured_at",
        [w.project],
      )
    ).map((r) => r.id);
  const term = (w: World, days: number) =>
    query(db.ownerUrl, "UPDATE project SET location_retention_days = $2 WHERE id = $1", [
      w.project,
      days,
    ]);

  test("a point older than the term goes, a younger one and the visit stay; shortening applies", async () => {
    await query(db.ownerUrl, "DELETE FROM location_point");
    const visit = await addVisit(db.ownerUrl, a, { date: "2026-08-02", photos: [] });
    // 90 days by default: NOW minus 91 days goes, minus 89 days stays.
    await point(a, "2026-08-02 12:00+00", visit.id);
    const recent = await point(a, "2026-08-04 12:00+00");
    const month = await point(a, "2026-10-05 12:00+00");
    // Project B keeps 365 days: its point of the same age stays.
    await term(b, 365);
    const other = await point(b, "2026-08-02 12:00+00");

    const first = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(first).toMatchObject({ locationPoints: 1, failed: 0 });
    expect(await left(a)).toEqual([recent, month]);
    expect(await left(b)).toEqual([other]);
    // The visit of the deleted point is not touched.
    expect(await query(db.ownerUrl, "SELECT id FROM visit WHERE id = $1", [visit.id])).toHaveLength(
      1,
    );

    // Shortened to 30 days: the next run deletes what is older than 30 days.
    await term(a, 30);
    const second = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(second).toMatchObject({ locationPoints: 1, failed: 0 });
    expect(await left(a)).toEqual([month]);
    // Extended again: nothing comes back, nothing more goes.
    await term(a, 365);
    expect(await runRetention({ db: app, files: undefined, logger, now: () => NOW })).toMatchObject(
      { locationPoints: 0 },
    );
    expect(await left(a)).toEqual([month]);
    await term(a, 90);
    await term(b, 90);
  });

  test("with the log switched off the points still go by their term", async () => {
    await query(db.ownerUrl, "DELETE FROM location_point");
    await query(db.ownerUrl, "UPDATE project SET location_log_enabled = false WHERE id = $1", [
      a.project,
    ]);
    await point(a, "2026-08-01 12:00+00");
    const kept = await point(a, "2026-10-20 12:00+00");
    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(result).toMatchObject({ locationPoints: 1, failed: 0 });
    expect(await left(a)).toEqual([kept]);
  });

  test("more points than a batch are all deleted", async () => {
    await query(db.ownerUrl, "DELETE FROM location_point");
    await term(a, 7);
    await query(
      db.ownerUrl,
      `INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m,
                                   measured_at, clock_skew_ms)
       SELECT gen_random_uuid(), $1, $2, $3, 'photo', 52.23, 21.01, 5,
              timestamptz '2026-10-01 00:00+00' + n * interval '1 second', 0
         FROM generate_series(1, $4::int) AS n`,
      [a.tenant, a.project, a.worker, LOCATION_BATCH + 10],
    );
    const result = await runRetention({ db: app, files: undefined, logger, now: () => NOW });
    expect(result).toMatchObject({ locationPoints: LOCATION_BATCH + 10, failed: 0 });
    expect(await left(a)).toEqual([]);
    await term(a, 90);
  });
});

test("the schedule runs at once and stops cleanly", async () => {
  const runs: string[] = [];
  const schedule = startRetention(
    {
      db: app,
      files: undefined,
      logger: pino({ level: "silent" }),
      now: () => {
        runs.push("run");
        return NOW;
      },
    },
    60_000,
  );
  await expect.poll(() => runs.length).toBe(1);
  await schedule.stop();
});
