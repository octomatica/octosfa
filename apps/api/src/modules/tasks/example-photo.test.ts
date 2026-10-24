// Г6 (task 4.6, ADR-0054 п. 5): the example photo of a task against Postgres and MinIO in containers
// — from the phone by a presigned link like a visit photo, from the admin app in the request body,
// download links for who sees the task.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { pushEvents, query } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import {
  mobileToken,
  OUTLET,
  RETENTION_MONTHS_A,
  seedVisits,
} from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { createS3PhotoStorage, PHOTO_MAX_BYTES } from "../visits/index.ts";
import { localDate } from "./service.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
/** Starts like a JPEG (SOI and a marker); storage does not look further. */
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("example photo")]);
const SHA = createHash("sha256").update(JPEG).digest("hex");

const TASK = "1b000000-0000-4000-8000-000000000001";
const PHOTO = "1c000000-0000-4000-8000-000000000001";
const NO_PHOTO = "1b000000-0000-4000-8000-000000000002";

let minio: Minio;
let h: Harness;
const tokens = { supervisor: "", worker: "", admin: "" };

beforeAll(async () => {
  minio = await startMinio();
  h = await harness(undefined, {
    seed: async (db) => {
      await seedVisits(db);
      await query(
        db.ownerUrl,
        "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2",
        [USERS.supervisor.id, USERS.fieldWorker.id],
      );
    },
    storage: createS3PhotoStorage(minio.config),
    // Storage checks signatures against real time.
    start: new Date(),
  });
  tokens.supervisor = await mobileToken(h, USERS.supervisor.email);
  tokens.worker = await mobileToken(h, USERS.fieldWorker.email);
  const login = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email: USERS.projectAdmin.email, password: PASSWORD },
  });
  tokens.admin = login.json().access_token;
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

// In the project's zone, as the API checks the due date: the UTC date is a day behind after 22:00.
const today = () => localDate("Europe/Warsaw", new Date());
const inject = (token: string, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  h.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${token}` },
    ...(payload ? { payload } : {}),
  });

const workerSyncs = async () =>
  (await pushEvents(h.db.ownerUrl, { kind: "sync", recipient: USERS.fieldWorker.id })).length;

const step = (task: string, name: "upload-url" | "complete") =>
  `${MOBILE}/projects/${P}/tasks/${task}/example-photo/${name}`;

describe("from the phone", () => {
  beforeAll(async () => {
    const body = {
      assignee_id: USERS.fieldWorker.id,
      outlet_id: OUTLET.a,
      due_date: "2099-01-01",
      description: "Как на фото",
      photo_required: true,
    };
    const set = await inject(tokens.supervisor, "PUT", `${MOBILE}/projects/${P}/tasks/${TASK}`, {
      ...body,
      example_photo_id: PHOTO,
    });
    expect(set.statusCode).toBe(201);
    expect(set.json()).toMatchObject({ example_photo_id: PHOTO, example_photo_uploaded: false });
    const plain = await inject(
      tokens.supervisor,
      "PUT",
      `${MOBILE}/projects/${P}/tasks/${NO_PHOTO}`,
      body,
    );
    expect(plain.statusCode).toBe(201);
  });

  test("before the upload: no download link (404), complete — 409 not_uploaded", async () => {
    const link = await inject(
      tokens.worker,
      "GET",
      `${MOBILE}/projects/${P}/tasks/${TASK}/example-photo`,
    );
    expect(link.statusCode).toBe(404);
    expect(link.json().code).toBe("photo_not_found");
    const early = await inject(tokens.supervisor, "POST", step(TASK, "complete"), {
      size_bytes: JPEG.length,
      sha256: SHA,
    });
    expect(early.statusCode).toBe(409);
    expect(early.json().code).toBe("not_uploaded");
  });

  test("upload-url, PUT, complete: the key of ADR-0054, the worker then downloads the file", async () => {
    const res = await inject(tokens.supervisor, "POST", step(TASK, "upload-url"), {
      size_bytes: JPEG.length,
      sha256: SHA,
    });
    expect(res.statusCode).toBe(200);
    const link = res.json();
    expect(link.uploaded).toBe(false);
    const now = new Date();
    const month = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
    expect(decodeURIComponent(new URL(link.url).pathname)).toBe(
      `/sfa-photos/${P}/tasks/${month}/${TASK}/${PHOTO}.jpg`,
    );
    expect(link.headers).toEqual({
      "content-type": "image/jpeg",
      "content-length": String(JPEG.length),
    });
    expect(
      (await fetch(link.url, { method: "PUT", headers: link.headers, body: JPEG })).status,
    ).toBe(200);

    const before = (
      await query(h.db.ownerUrl, "SELECT change_seq FROM visit_task WHERE id = $1", [TASK])
    )[0];
    const syncs = await workerSyncs();
    const done = await inject(tokens.supervisor, "POST", step(TASK, "complete"), {
      size_bytes: JPEG.length,
      sha256: SHA.toUpperCase(),
    });
    expect(done.statusCode).toBe(200);
    const body = done.json();
    expect(body.photo_id).toBe(PHOTO);
    const [row] = await query(
      h.db.ownerUrl,
      `SELECT example_photo_size_bytes, example_photo_sha256, change_seq,
              $2::timestamptz = example_photo_uploaded_at + make_interval(months => $3) AS retention,
              $2::timestamptz = example_photo_expires_at AS stored
         FROM visit_task WHERE id = $1`,
      [TASK, body.expires_at, RETENTION_MONTHS_A],
    );
    expect(row).toMatchObject({
      example_photo_size_bytes: JPEG.length,
      example_photo_sha256: SHA,
      retention: true,
      // Kept since task 7.4: the retention moves it, the worker deletes the file after it.
      stored: true,
    });
    expect(Number(row?.change_seq)).toBeGreaterThan(Number(before?.change_seq));
    // The assignee's phones sync now (ADR-0118).
    expect(await workerSyncs()).toBe(syncs + 1);

    // The assignee learns «uploaded» from the stream and downloads the file by the link.
    const pull = await inject(tokens.worker, "POST", `${MOBILE}/projects/${P}/sync/pull`, {
      streams: { tasks: null, plans: null },
    });
    expect(pull.json().streams.tasks).toBeUndefined();
    const stream = await inject(tokens.worker, "POST", `${MOBILE}/projects/${P}/sync/pull`, {
      streams: { tasks: {} },
    });
    expect(
      stream.json().streams.tasks.records.find((r: { id: string }) => r.id === TASK),
    ).toMatchObject({
      example_photo_uploaded: true,
    });
    const download = await inject(
      tokens.worker,
      "GET",
      `${MOBILE}/projects/${P}/tasks/${TASK}/example-photo`,
    );
    expect(download.statusCode).toBe(200);
    const file = await fetch(download.json().url);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(JPEG);
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({ msg: "tasks.example_photo_uploaded", task_id: TASK }),
    );
  });

  test("repeats: upload-url says uploaded, complete with the same file — 200, another — 409 conflict", async () => {
    const again = await inject(tokens.supervisor, "POST", step(TASK, "upload-url"), {
      size_bytes: JPEG.length,
      sha256: SHA,
    });
    expect(again.json()).toEqual({ uploaded: true });
    const syncs = await workerSyncs();
    const same = await inject(tokens.supervisor, "POST", step(TASK, "complete"), {
      size_bytes: JPEG.length,
      sha256: SHA,
    });
    expect(same.statusCode).toBe(200);
    // A repeat marks nothing: no push either.
    expect(await workerSyncs()).toBe(syncs);
    const other = await inject(tokens.supervisor, "POST", step(TASK, "complete"), {
      size_bytes: JPEG.length + 1,
      sha256: SHA,
    });
    expect(other.statusCode).toBe(409);
    expect(other.json().code).toBe("conflict");
  });

  test("another task with the same example_photo_id gets its own key, the uploaded file stays", async () => {
    const copy = "1b000000-0000-4000-8000-000000000004";
    const set = await inject(tokens.supervisor, "PUT", `${MOBILE}/projects/${P}/tasks/${copy}`, {
      assignee_id: USERS.fieldWorker.id,
      outlet_id: OUTLET.a,
      due_date: "2099-01-01",
      description: "Чужой id фото",
      photo_required: false,
      example_photo_id: PHOTO,
    });
    expect(set.statusCode).toBe(201);
    const res = await inject(tokens.supervisor, "POST", step(copy, "upload-url"), {
      size_bytes: JPEG.length,
      sha256: SHA,
    });
    expect(res.json().uploaded).toBe(false);
    expect(decodeURIComponent(new URL(res.json().url).pathname)).toMatch(
      new RegExp(`/${copy}/${PHOTO}\\.jpg$`),
    );
  });

  test("only the author uploads; a task without a photo — 404; too large — 422; wrong size — 409", async () => {
    const worker = await inject(tokens.worker, "POST", step(TASK, "upload-url"), {
      size_bytes: 10,
      sha256: SHA,
    });
    expect(worker.statusCode).toBe(404);
    expect(worker.json().code).toBe("photo_not_found");
    const none = await inject(tokens.supervisor, "POST", step(NO_PHOTO, "upload-url"), {
      size_bytes: 10,
      sha256: SHA,
    });
    expect(none.json().code).toBe("photo_not_found");

    const big = "1b000000-0000-4000-8000-000000000003";
    const set = await inject(tokens.supervisor, "PUT", `${MOBILE}/projects/${P}/tasks/${big}`, {
      assignee_id: USERS.fieldWorker.id,
      outlet_id: OUTLET.a,
      due_date: "2099-01-01",
      description: "x",
      photo_required: false,
      example_photo_id: "1c000000-0000-4000-8000-000000000003",
    });
    expect(set.statusCode).toBe(201);
    const tooLarge = await inject(tokens.supervisor, "POST", step(big, "upload-url"), {
      size_bytes: PHOTO_MAX_BYTES + 1,
      sha256: SHA,
    });
    expect(tooLarge.statusCode).toBe(422);
    expect(tooLarge.json().code).toBe("too_large");
    const link = (
      await inject(tokens.supervisor, "POST", step(big, "upload-url"), {
        size_bytes: JPEG.length,
        sha256: SHA,
      })
    ).json();
    await fetch(link.url, { method: "PUT", headers: link.headers, body: JPEG });
    const mismatch = await inject(tokens.supervisor, "POST", step(big, "complete"), {
      size_bytes: JPEG.length + 5,
      sha256: SHA,
    });
    expect(mismatch.statusCode).toBe(409);
    expect(mismatch.json().code).toBe("size_mismatch");
  });
});

describe("from the admin app", () => {
  test("one file for every task of the request; the card links to it", async () => {
    const res = await inject(tokens.admin, "POST", `${ADMIN}/projects/${P}/tasks`, {
      items: [
        { outlet_id: OUTLET.a, assignee_id: USERS.fieldWorker.id },
        { outlet_id: OUTLET.a, assignee_id: USERS.supervisor.id },
      ],
      due_date: today(),
      description: "Выкладка как на фото",
      photo_required: true,
      example_photo: { content_base64: JPEG.toString("base64") },
    });
    expect(res.statusCode).toBe(201);
    const [first, second] = res.json().tasks;
    expect(first.has_example_photo).toBe(true);
    const rows = await query(
      h.db.ownerUrl,
      `SELECT example_photo_id, example_photo_storage_key, example_photo_sha256, example_photo_uploaded_at IS NOT NULL AS uploaded
         FROM visit_task WHERE id IN ($1, $2)`,
      [first.id, second.id],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(rows[1]);
    expect(rows[0]).toMatchObject({ example_photo_sha256: SHA, uploaded: true });

    const card = await inject(tokens.admin, "GET", `${ADMIN}/projects/${P}/tasks/${first.id}`);
    const file = await fetch(card.json().example_photo_url);
    expect(Buffer.from(await file.arrayBuffer())).toEqual(JPEG);
    // The supervisor who does the second task downloads the same file from the phone.
    const link = await inject(
      tokens.supervisor,
      "GET",
      `${MOBILE}/projects/${P}/tasks/${second.id}/example-photo`,
    );
    expect(link.statusCode).toBe(200);

    // Its term is the upload plus the retention (ADR-0086); once the worker deleted the file the
    // card says so and the phone gets «no photo», like a photo never uploaded.
    const [term] = await query(
      h.db.ownerUrl,
      `SELECT example_photo_expires_at = example_photo_uploaded_at + make_interval(months => $2)
                AS retention
         FROM visit_task WHERE id = $1`,
      [first.id, RETENTION_MONTHS_A],
    );
    expect(term?.retention).toBe(true);
    await query(
      h.db.ownerUrl,
      "UPDATE visit_task SET example_photo_deleted_at = '2026-10-15T09:00:00Z' WHERE id = $1",
      [second.id],
    );
    const gone = await inject(tokens.admin, "GET", `${ADMIN}/projects/${P}/tasks/${second.id}`);
    expect(gone.json()).toMatchObject({
      has_example_photo: true,
      example_photo_url: null,
      example_photo_deleted_at: "2026-10-15T09:00:00.000Z",
    });
    expect(card.json().example_photo_deleted_at).toBeNull();
    const none = await inject(
      tokens.supervisor,
      "GET",
      `${MOBILE}/projects/${P}/tasks/${second.id}/example-photo`,
    );
    expect(none.statusCode).toBe(404);
    // The stream tells the phone the example is gone, so it stops asking for the file.
    const after = await inject(tokens.supervisor, "POST", `${MOBILE}/projects/${P}/sync/pull`, {
      streams: { tasks: {} },
    });
    const records = after.json().streams.tasks.records as { id: string }[];
    expect(records.find((r) => r.id === second.id)).toMatchObject({
      example_photo_uploaded: false,
    });
  });

  test("not a JPEG — 400; larger than the limit — 400 (body/example_photo)", async () => {
    const body = {
      items: [{ outlet_id: OUTLET.a, assignee_id: USERS.fieldWorker.id }],
      due_date: today(),
      description: "x",
      photo_required: false,
    };
    const png = await inject(tokens.admin, "POST", `${ADMIN}/projects/${P}/tasks`, {
      ...body,
      example_photo: { content_base64: Buffer.from("\x89PNG....").toString("base64") },
    });
    expect(png.statusCode).toBe(400);
    expect(png.json().message).toMatch(/^body\/example_photo/);
    const big = Buffer.alloc(PHOTO_MAX_BYTES + 1, 0xff);
    const large = await inject(tokens.admin, "POST", `${ADMIN}/projects/${P}/tasks`, {
      ...body,
      example_photo: { content_base64: big.toString("base64") },
    });
    expect(large.statusCode).toBe(400);
  });
});
