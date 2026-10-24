// Shelf recognition (RFC-6, ADR-0113) against Postgres, MinIO and Valkey in containers: the
// dispatcher plans questions in visits by the rules and the month's limit, a job sends the photos
// to a provider and stores the checked and matched result, an asynchronous provider is polled,
// failures end as `failed`, and the BullMQ worker runs it all from the rows.
import { randomUUID } from "node:crypto";
import type { RecognitionRequest, ShelfRecognitionResult } from "@sfa/config";
import { createAppDatabase, sql } from "@sfa/db";
import pino from "pino";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import {
  addVisit,
  createWorld,
  migratedDatabase,
  query,
  type TestDatabase,
  type World,
} from "../../test/db.ts";
import { type Minio, startMinio, startValkey, type Valkey } from "../../test/storage.ts";
import { createPhotoFiles, type PhotoFiles } from "../thumbs/files.ts";
import { createFakeProvider, FAKE_MIN_BYTES } from "./fake.ts";
import { failureCode, MAX_SEND_ATTEMPTS, type RecognitionJob, runRecognition } from "./job.ts";
import { planProject, WAIT_FOR_PHOTOS_HOURS } from "./plan.ts";
import {
  InvalidRecognitionResponse,
  RecognitionProviderError,
  type ShelfRecognitionProvider,
} from "./provider.ts";
import { createProvider } from "./providers.ts";
import {
  createRecognitionQueue,
  startRecognitionDispatcher,
  startRecognitionWorker,
} from "./queue.ts";

let db: TestDatabase;
let app: ReturnType<typeof createAppDatabase>;
let minio: Minio;
let valkey: Valkey;
let files: PhotoFiles;
let w: World;

const today = new Date().toISOString().slice(0, 10);
const shelf = new Uint8Array(4096).fill(7);

beforeAll(async () => {
  [db, minio, valkey] = await Promise.all([migratedDatabase(), startMinio(), startValkey()]);
  app = createAppDatabase({ connectionString: db.appUrl, max: 4 });
  files = createPhotoFiles(minio.config);
});

afterAll(async () => {
  files?.close();
  await app?.close();
  await Promise.all([minio?.stop(), valkey?.stop()]);
});

// Every test gets its own project: the limit and the rows of one never reach another.
beforeEach(async () => {
  w = await createWorld(db.ownerUrl, "Recognition");
  await query(db.ownerUrl, `UPDATE product SET category = 'Soft drinks' WHERE project_id = $1`, [
    w.project,
  ]);
  await query(
    db.ownerUrl,
    `INSERT INTO product (tenant_id, project_id, external_code, name, brand, category)
     VALUES ($1, $2, 'P9', 'Chips', 'Crunchy', 'Snacks'),
            ($1, $2, 'P10', 'Old', 'Gone', 'Soft drinks')`,
    [w.tenant, w.project],
  );
  await query(db.ownerUrl, `UPDATE product SET active = false WHERE external_code = 'P10'`, []);
  await setLimit(100);
});

async function setLimit(limit: number) {
  await query(
    db.ownerUrl,
    `UPDATE project SET recognition_monthly_photo_limit = $2 WHERE id = $1`,
    [w.project, limit],
  );
}

async function addRule(
  input: {
    keys?: string[];
    category?: string | null;
    competitors?: string[];
    activeFrom?: string;
    active?: boolean;
  } = {},
) {
  const id = randomUUID();
  await query(
    db.ownerUrl,
    `INSERT INTO recognition_rule (id, tenant_id, project_id, question_keys, category,
                                   competitor_brands, active_from, active)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      w.tenant,
      w.project,
      input.keys ?? ["shelf_photo"],
      input.category === undefined ? "Soft drinks" : input.category,
      input.competitors ?? ["Pepsi"],
      input.activeFrom ?? "2026-01-01",
      input.active ?? true,
    ],
  );
  return id;
}

/** A visit received `hoursAgo` with shelf photos; uploaded ones are stored unless `noFile`. */
async function visitWith(
  photos: {
    key?: string;
    pending?: boolean;
    removed?: boolean;
    noFile?: boolean;
    bytes?: Uint8Array;
  }[],
  hoursAgo = 1,
) {
  const visit = await addVisit(db.ownerUrl, w, {
    date: today,
    photos: photos.map((p, i) => ({
      key: p.key ?? "shelf_photo",
      takenAt: `${today} 09:0${i}`,
      ...(p.pending ? { pending: true } : {}),
      ...(p.removed ? { removed: true } : {}),
    })),
  });
  await query(
    db.ownerUrl,
    `UPDATE visit SET received_at = now() - make_interval(hours => $2) WHERE id = $1`,
    [visit.id, hoursAgo],
  );
  for (const [i, photo] of visit.photos.entries()) {
    const p = photos[i];
    if (p?.pending || p?.noFile) continue;
    const [row] = await query(db.ownerUrl, `SELECT storage_key FROM photo WHERE id = $1`, [photo]);
    await files.put(row?.storage_key as string, p?.bytes ?? shelf);
  }
  return visit;
}

type RecognitionRow = {
  id: string;
  visit_id: string;
  question_key: string;
  rule_id: string;
  rule_version: number;
  status: string;
  request: RecognitionRequest;
  skipped_photos: { photo_id: string; issue: string }[];
  charged_photos: number;
  result: ShelfRecognitionResult | null;
  provider: string | null;
  model: string | null;
  prompt_version: string | null;
  provider_ticket: string | null;
  error: string | null;
  attempts: number;
  finished_at: Date | null;
};

const rows = async () =>
  (await query(
    db.ownerUrl,
    `SELECT * FROM shelf_recognition WHERE project_id = $1 ORDER BY created_at, visit_id`,
    [w.project],
  )) as unknown as RecognitionRow[];

const row = async (id: string) =>
  (await query(db.ownerUrl, `SELECT * FROM shelf_recognition WHERE id = $1`, [id]))[0] as unknown as
    | RecognitionRow
    | undefined;

const jobOf = (id: string): RecognitionJob => ({ ...w.ctx, recognitionId: id });

describe("planning", () => {
  test("a question with every photo uploaded is queued with the brands of its rule", async () => {
    const rule = await addRule();
    const visit = await visitWith([{}, {}]);
    // Not by this rule: another question, a photo removed by a correction.
    await visitWith([{ key: "other_photo" }]);
    const removed = await visitWith([{ removed: true }]);

    const plan = await planProject(app, w.ctx);
    expect(plan).toEqual({
      busy: false,
      planned: { queued: 1, over_limit: 0, bad_photo: 0 },
      queued: [expect.any(String)],
    });
    const [r] = await rows();
    expect(r).toMatchObject({
      id: plan.queued[0],
      visit_id: visit.id,
      question_key: "shelf_photo",
      rule_id: rule,
      rule_version: 1,
      status: "queued",
      skipped_photos: [],
      charged_photos: 2,
      result: null,
      finished_at: null,
    });
    // Own brands: active SKU of the category; competitors from the rule.
    expect(r?.request).toEqual({
      request_id: r?.id,
      category: "Soft drinks",
      own_brands: ["Brand"],
      competitor_brands: ["Pepsi"],
      photos: visit.photos.map((photo_id) => ({ photo_id, content_type: "image/jpeg" })),
    });
    expect((await rows()).some((x) => x.visit_id === removed.id)).toBe(false);

    // Again: nothing new, the queued row is queued again (Valkey may have lost it).
    const again = await planProject(app, w.ctx);
    expect(again.planned).toEqual({ queued: 0, over_limit: 0, bad_photo: 0 });
    expect(again.queued).toEqual(plan.queued);
  });

  test("a question waits for its photos up to 48 hours, then goes without them", async () => {
    await addRule({ category: null, competitors: [] });
    const waiting = await visitWith([{}, { pending: true }]);
    const late = await visitWith([{}, { pending: true }], WAIT_FOR_PHOTOS_HOURS + 1);
    const none = await visitWith([{ pending: true }], WAIT_FOR_PHOTOS_HOURS + 1);

    expect((await planProject(app, w.ctx)).planned).toEqual({
      queued: 1,
      over_limit: 0,
      bad_photo: 1,
    });
    const byVisit = new Map((await rows()).map((r) => [r.visit_id, r]));
    expect(byVisit.has(waiting.id)).toBe(false);
    expect(byVisit.get(late.id)).toMatchObject({
      status: "queued",
      charged_photos: 1,
      skipped_photos: [{ photo_id: late.photos[1], issue: "not_uploaded" }],
    });
    expect(byVisit.get(late.id)?.request.own_brands).toEqual(["Brand", "Crunchy"]);
    expect(byVisit.get(none.id)).toMatchObject({
      status: "bad_photo",
      charged_photos: 0,
      result: {
        brands: [
          { brand: "Brand", kind: "own", facings: 0 },
          { brand: "Crunchy", kind: "own", facings: 0 },
        ],
        other_facings: 0,
        total_facings: 0,
        photos: [{ photo_id: none.photos[0], usable: false, issues: ["not_uploaded"] }],
      },
    });
    expect(byVisit.get(none.id)?.finished_at).toBeInstanceOf(Date);
  });

  test("the month's limit: a question over it is over_limit, nothing is charged", async () => {
    await addRule();
    await setLimit(3);
    const first = await visitWith([{}, {}], 3);
    const big = await visitWith([{}, {}], 2);
    const small = await visitWith([{}], 1);
    await planProject(app, w.ctx);
    const byVisit = new Map((await rows()).map((r) => [r.visit_id, r]));
    expect(byVisit.get(first.id)).toMatchObject({ status: "queued", charged_photos: 2 });
    expect(byVisit.get(big.id)).toMatchObject({ status: "over_limit", charged_photos: 0 });
    expect(byVisit.get(big.id)?.finished_at).toBeInstanceOf(Date);
    expect(byVisit.get(small.id)).toMatchObject({ status: "queued", charged_photos: 1 });

    // Used up: the next question is over the limit too, also in a later round.
    const next = await visitWith([{}]);
    await planProject(app, w.ctx);
    expect((await rows()).find((r) => r.visit_id === next.id)?.status).toBe("over_limit");
  });

  test("off, inactive and future rules plan nothing; the older of two rules wins", async () => {
    await setLimit(0);
    const older = await addRule({ competitors: ["Pepsi"] });
    await visitWith([{}]);
    expect((await planProject(app, w.ctx)).planned.queued).toBe(0);
    expect(await rows()).toEqual([]);

    await setLimit(100);
    await query(db.ownerUrl, `UPDATE recognition_rule SET active = false WHERE id = $1`, [older]);
    await addRule({ activeFrom: "2999-01-01" });
    expect((await planProject(app, w.ctx)).planned.queued).toBe(0);

    await query(
      db.ownerUrl,
      `UPDATE recognition_rule SET active = true, version = 3, created_at = now() - interval '1 day'
        WHERE id = $1`,
      [older],
    );
    await addRule({ competitors: ["Cola"] });
    await planProject(app, w.ctx);
    const [r] = await rows();
    expect(r).toMatchObject({ rule_id: older, rule_version: 3 });
    expect(r?.request.competitor_brands).toEqual(["Pepsi"]);
  });

  test("more than 10 photos: the first 10 go, the rest are not_sent", async () => {
    await addRule();
    const visit = await visitWith(Array.from({ length: 12 }, () => ({})));
    await planProject(app, w.ctx);
    const [r] = await rows();
    expect(r?.request.photos).toHaveLength(10);
    expect(r?.charged_photos).toBe(10);
    expect(r?.skipped_photos.map((s) => s.issue)).toEqual(["not_sent", "not_sent"]);
    expect(r?.skipped_photos.map((s) => s.photo_id).sort()).toEqual(
      visit.photos.filter((p) => !r?.request.photos.some((q) => q.photo_id === p)).sort(),
    );
  });

  test("a project planned by another worker is skipped", async () => {
    await addRule();
    await visitWith([{}]);
    const holder = createAppDatabase({ connectionString: db.appUrl, max: 1 });
    try {
      await holder.withContext(w.ctx, async (tx) => {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtextextended(${`recognition:${w.project}`}, 0))`,
        );
        expect(await planProject(app, w.ctx)).toEqual({
          busy: true,
          planned: { queued: 0, over_limit: 0, bad_photo: 0 },
          queued: [],
        });
      });
    } finally {
      await holder.close();
    }
  });
});

/** A planned, queued question of a fresh visit; returns its row id. */
async function queuedQuestion(photos: Parameters<typeof visitWith>[0] = [{}, {}]) {
  await addRule();
  const visit = await visitWith(photos);
  const plan = await planProject(app, w.ctx);
  return { id: plan.queued[0] as string, visit };
}

describe("a job", () => {
  test("sends the photos, stores the matched result once", async () => {
    const { id, visit } = await queuedQuestion();
    const seen: { request: RecognitionRequest; photos: string[]; bytes: number[] }[] = [];
    const fake = createFakeProvider();
    const provider: ShelfRecognitionProvider = {
      name: "fake",
      async recognize(request, images, signal) {
        seen.push({
          request,
          photos: images.map((i) => i.photoId),
          bytes: images.map((i) => i.bytes.byteLength),
        });
        return fake.recognize(request, images, signal);
      },
    };
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "ok",
    });
    expect(seen).toEqual([
      { request: (await row(id))?.request, photos: visit.photos, bytes: [4096, 4096] },
    ]);
    const r = await row(id);
    expect(r).toMatchObject({
      status: "ok",
      provider: "fake",
      model: "fake-1",
      prompt_version: "fake",
      charged_photos: 2,
      attempts: 1,
      error: null,
    });
    expect(r?.finished_at).toBeInstanceOf(Date);
    expect(r?.result?.brands.map((b) => [b.brand, b.kind])).toEqual([
      ["Brand", "own"],
      ["Pepsi", "competitor"],
    ]);
    expect(r?.result?.total_facings).toBe(
      (r?.result?.brands.reduce((n, b) => n + b.facings, 0) ?? 0) + (r?.result?.other_facings ?? 0),
    );

    // Again: the row is done, the provider is not called.
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "skipped",
    });
    expect(seen).toHaveLength(1);
    expect(await runRecognition({ db: app, files, provider }, jobOf(randomUUID()))).toEqual({
      outcome: "skipped",
    });
  });

  test("a missing file is file_missing: partial, charged only what was sent", async () => {
    const { id, visit } = await queuedQuestion([
      {},
      { noFile: true },
      { bytes: new Uint8Array(10) },
    ]);
    const provider = createFakeProvider();
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "partial",
    });
    const r = await row(id);
    expect(r?.charged_photos).toBe(2);
    expect(r?.skipped_photos).toEqual([{ photo_id: visit.photos[1], issue: "file_missing" }]);
    expect(r?.result?.photos).toEqual([
      { photo_id: visit.photos[0], usable: true, issues: [] },
      { photo_id: visit.photos[2], usable: false, issues: ["not_shelf"] },
      { photo_id: visit.photos[1], usable: false, issues: ["file_missing"] },
    ]);
  });

  test("no file at all: bad_photo without a call, nothing charged", async () => {
    const { id } = await queuedQuestion([{ noFile: true }]);
    const provider: ShelfRecognitionProvider = {
      name: "never",
      recognize: () => Promise.reject(new Error("must not be called")),
    };
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "bad_photo",
    });
    expect(await row(id)).toMatchObject({ status: "bad_photo", charged_photos: 0, provider: null });
  });

  test("an asynchronous provider: the ticket is kept and polled until the answer", async () => {
    const { id } = await queuedQuestion();
    const provider = createFakeProvider({ pendingPolls: 2 });
    const deps = { db: app, files, provider };
    expect(await runRecognition(deps, jobOf(id))).toEqual({
      outcome: "pending",
      retryAfterSeconds: 1,
    });
    const pending = await row(id);
    expect(pending?.provider_ticket).toEqual(expect.any(String));
    expect(pending?.status).toBe("queued");
    expect(await runRecognition(deps, jobOf(id))).toEqual({
      outcome: "pending",
      retryAfterSeconds: 1,
    });
    expect(await runRecognition(deps, jobOf(id))).toEqual({ outcome: "finished", status: "ok" });
    expect(await row(id)).toMatchObject({ status: "ok", provider_ticket: null, attempts: 1 });
  });

  test("a pending job past its time is failed; a provider without poll is refused", async () => {
    const { id } = await queuedQuestion();
    await runRecognition(
      { db: app, files, provider: createFakeProvider({ pendingPolls: 1 }) },
      jobOf(id),
    );
    await expect(
      runRecognition(
        { db: app, files, provider: { name: "sync", recognize: createFakeProvider().recognize } },
        jobOf(id),
      ),
    ).rejects.toThrow(RecognitionProviderError);
    expect(
      await runRecognition(
        { db: app, files, provider: createFakeProvider(), pendingTimeoutMs: 0 },
        jobOf(id),
      ),
    ).toEqual({ outcome: "finished", status: "failed" });
    expect(await row(id)).toMatchObject({
      status: "failed",
      error: "timeout",
      provider_ticket: null,
    });
  });

  test("an answer off the contract is thrown, the row stays queued", async () => {
    const { id } = await queuedQuestion();
    const provider: ShelfRecognitionProvider = {
      name: "broken",
      recognize: async () => ({ state: "done", response: { status: "ok", brands: "many" } }),
    };
    const err = await runRecognition({ db: app, files, provider }, jobOf(id)).catch((e) => e);
    expect(err).toBeInstanceOf(InvalidRecognitionResponse);
    expect(failureCode(err)).toBe("invalid_response");
    expect(failureCode(new RecognitionProviderError("no", { retryable: false }))).toBe("rejected");
    expect(failureCode(new RecognitionProviderError("later", { retryable: true }))).toBe(
      "provider_error",
    );
    expect(await row(id)).toMatchObject({ status: "queued", attempts: 1 });
  });
});

describe("guards before a paid call", () => {
  test("recognition switched off after queueing: nothing is sent, the row is over_limit", async () => {
    const { id } = await queuedQuestion();
    await setLimit(0);
    const provider: ShelfRecognitionProvider = {
      name: "never",
      recognize: () => Promise.reject(new Error("must not be called")),
    };
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "over_limit",
    });
    expect(await row(id)).toMatchObject({ status: "over_limit", charged_photos: 0 });
  });

  test("a row out of calls fails without another call", async () => {
    const { id } = await queuedQuestion();
    await query(db.ownerUrl, `UPDATE shelf_recognition SET attempts = $2 WHERE id = $1`, [
      id,
      MAX_SEND_ATTEMPTS,
    ]);
    const provider: ShelfRecognitionProvider = {
      name: "never",
      recognize: () => Promise.reject(new Error("must not be called")),
    };
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "failed",
    });
    expect(await row(id)).toMatchObject({ status: "failed", error: "provider_error" });
  });

  test("an asynchronous answer off the contract fails at once, the ticket is not polled again", async () => {
    const { id } = await queuedQuestion();
    let polls = 0;
    const provider: ShelfRecognitionProvider = {
      name: "async",
      recognize: async () => ({ state: "pending", ticket: "t-1", retryAfterSeconds: 1 }),
      poll: async () => {
        polls += 1;
        return { state: "done", response: { status: "ok" } };
      },
    };
    await runRecognition({ db: app, files, provider }, jobOf(id));
    expect(await runRecognition({ db: app, files, provider }, jobOf(id))).toEqual({
      outcome: "finished",
      status: "failed",
    });
    expect(polls).toBe(1);
    expect(await row(id)).toMatchObject({
      status: "failed",
      error: "invalid_response",
      provider_ticket: null,
    });
  });
});

describe("the fake provider", () => {
  test("is deterministic, refuses an unknown ticket and honours an aborted signal", async () => {
    const fake = createFakeProvider();
    const request: RecognitionRequest = {
      request_id: randomUUID(),
      category: null,
      own_brands: ["A"],
      competitor_brands: ["B"],
      photos: [{ photo_id: randomUUID(), content_type: "image/jpeg" }],
    };
    const image = [
      {
        photoId: request.photos[0]?.photo_id as string,
        contentType: "image/jpeg" as const,
        bytes: shelf,
      },
    ];
    const signal = new AbortController().signal;
    expect(await fake.recognize(request, image, signal)).toEqual(
      await fake.recognize(request, image, signal),
    );
    const small = [{ ...image[0], bytes: new Uint8Array(FAKE_MIN_BYTES - 1) }] as typeof image;
    expect(await fake.recognize(request, small, signal)).toMatchObject({
      state: "done",
      response: { status: "bad_photo", brands: [], other_facings: 0 },
    });
    await expect(fake.poll?.("nope", signal)).rejects.toThrow("unknown ticket");
    await expect(fake.recognize(request, image, AbortSignal.abort())).rejects.toThrow();
    expect(createProvider("off")).toBeUndefined();
    expect(createProvider("fake")?.name).toBe("fake");
  });
});

describe("the queue", () => {
  const silent = pino({ level: "silent" });

  async function until(check: () => Promise<boolean>, what: string) {
    const end = Date.now() + 20_000;
    while (!(await check())) {
      if (Date.now() > end) throw new Error(`${what} within 20 s`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }

  async function run(
    provider: ShelfRecognitionProvider,
    check: () => Promise<boolean>,
    what: string,
  ) {
    const captured: string[] = [];
    const queue = createRecognitionQueue(valkey.url, { attempts: 2, backoffMs: 50 });
    const worker = startRecognitionWorker({
      redisUrl: valkey.url,
      db: app,
      files,
      provider,
      logger: silent,
      // Queued rows of the earlier tests' projects run too: only this project's failures count.
      errors: {
        captureJobError: (_e, tags) => {
          if (tags.project === w.project) captured.push(tags.job);
        },
        close: async () => {},
      },
      ratePerMinute: 600,
    });
    const dispatcher = startRecognitionDispatcher({
      db: app,
      queue,
      logger: silent,
      intervalMs: 60_000,
    });
    try {
      await worker.ready();
      await until(check, what);
      return { captured, dispatcher };
    } finally {
      await dispatcher.stop();
      await worker.close();
      await queue.close();
    }
  }

  test("dispatcher → job in Valkey → result; an asynchronous provider waits delayed", async () => {
    await addRule();
    const sync = await visitWith([{}]);
    const { dispatcher } = await run(
      createFakeProvider({ pendingPolls: 1 }),
      async () => (await rows()).some((r) => r.visit_id === sync.id && r.status === "ok"),
      "no result",
    );
    expect(dispatcher.lastRun()).toBeGreaterThan(0);
  });

  test("a refused request fails at once, a failing provider after its attempts", async () => {
    await addRule();
    await visitWith([{}]);
    const refused = await run(
      {
        name: "refusing",
        recognize: () =>
          Promise.reject(new RecognitionProviderError("policy", { retryable: false })),
      },
      async () => (await rows())[0]?.status === "failed",
      "not failed",
    );
    expect((await rows())[0]).toMatchObject({ error: "rejected", attempts: 1 });
    expect(refused.captured).toEqual(["recognition.rejected"]);

    await visitWith([{}]);
    const failing = await run(
      { name: "down", recognize: () => Promise.reject(new Error("503")) },
      async () => (await rows()).filter((r) => r.status === "failed").length === 2,
      "not failed after attempts",
    );
    expect((await rows())[1]).toMatchObject({ error: "provider_error", attempts: 2 });
    expect(failing.captured).toEqual(["recognition"]);
  });

  test("a project whose planning breaks does not stop the others", async () => {
    await addRule();
    await visitWith([{}]);
    const lines: Record<string, unknown>[] = [];
    const added: RecognitionJob[] = [];
    const broken = { ...w.ctx };
    // The project of another test, with its rule's question broken by a value planning cannot read.
    const other = await createWorld(db.ownerUrl, "Broken");
    await query(
      db.ownerUrl,
      `UPDATE project SET recognition_monthly_photo_limit = 5 WHERE id = $1`,
      [other.project],
    );
    const dispatcher = startRecognitionDispatcher({
      db: {
        ...app,
        withContext: ((ctx, fn, options) =>
          ctx.projectId === other.project
            ? Promise.reject(new Error("broken project"))
            : app.withContext(ctx, fn, options)) as typeof app.withContext,
      },
      queue: { add: async (jobs) => void added.push(...jobs) },
      logger: pino({ level: "error" }, { write: (l: string) => void lines.push(JSON.parse(l)) }),
      intervalMs: 60_000,
    });
    try {
      await until(async () => added.some((j) => j.projectId === broken.projectId), "no job");
      expect(
        lines.some((l) => l.msg === "recognition: planning failed" && l.project === other.project),
      ).toBe(true);
    } finally {
      await dispatcher.stop();
    }
  });
});
