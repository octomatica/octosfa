// S1-U2, S1-11: photo upload of accepted visits over the mobile API against Postgres and MinIO in
// containers (RFC-1 «Фото»).
import { createHash } from "node:crypto";
import { CreateBucketCommand } from "@aws-sdk/client-s3";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import {
  B,
  mobileToken,
  PHOTO,
  RETENTION_MONTHS_A,
  seedVisits,
  storageKey,
  VISIT,
} from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { createS3PhotoStorage, type PhotoStorage, UPLOAD_URL_TTL_SECONDS } from "./index.ts";

const API = SURFACES.mobile.prefix;
const JPEG = Buffer.from("not really a jpeg, but bytes of a photo");
const SHA = createHash("sha256").update(JPEG).digest("hex");

let minio: Minio;
let h: Harness;
let worker: string;

beforeAll(async () => {
  minio = await startMinio();
  // Storage checks signatures against real time: the API clock starts now.
  h = await harness(undefined, {
    seed: seedVisits,
    storage: createS3PhotoStorage(minio.config),
    start: new Date(),
  });
  worker = await mobileToken(h, USERS.fieldWorker.email);
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

const photoUrl = (photo: string, step: "upload-url" | "complete", project: string = IDS.project) =>
  `${API}/projects/${project}/photos/${photo}/${step}`;

function uploadUrl(token: string | undefined, photo: string, project?: string) {
  return h.app.inject({
    method: "POST",
    url: photoUrl(photo, "upload-url", project),
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function complete(token: string, photo: string, body: unknown, project?: string) {
  return h.app.inject({
    method: "POST",
    url: photoUrl(photo, "complete", project),
    headers: { authorization: `Bearer ${token}` },
    payload: body as Record<string, unknown>,
  });
}

/** PUT of the file by a presigned link, as the device does it. */
function put(link: { url: string; headers: Record<string, string> }, body = JPEG) {
  return fetch(link.url, { method: "PUT", headers: link.headers, body });
}

async function photoRow(id: string, project: string = IDS.project) {
  const [row] = await query(
    h.db.ownerUrl,
    `SELECT upload_status, size_bytes, sha256, uploaded_at, expires_at,
            expires_at = uploaded_at + make_interval(months => $3) AS retention_applied
     FROM photo WHERE id = $1 AND project_id = $2`,
    [id, project, RETENTION_MONTHS_A],
  );
  return row;
}

describe("S1-U2: upload of a photo of an accepted visit", () => {
  test("upload-url: a link for 15 minutes on the key of RFC-1, PUT, complete", async () => {
    const before = Date.now();
    const res = await uploadUrl(worker, PHOTO.first);
    expect(res.statusCode).toBe(200);
    const link = res.json();
    const url = new URL(link.url);
    // Path-style MinIO URL: /<bucket>/<key>.
    expect(decodeURIComponent(url.pathname)).toBe(
      `/sfa-photos/${storageKey(IDS.project, "2026-10-15", VISIT.worker, PHOTO.first)}`,
    );
    expect(url.searchParams.get("X-Amz-Expires")).toBe(String(UPLOAD_URL_TTL_SECONDS));
    expect(UPLOAD_URL_TTL_SECONDS).toBe(15 * 60);
    const expiresIn = Date.parse(link.expires_at) - before;
    expect(expiresIn).toBeGreaterThan(14 * 60_000);
    expect(expiresIn).toBeLessThanOrEqual(15 * 60_000 + 5_000);
    expect(link.headers).toEqual({ "content-type": "image/jpeg" });
    expect(link.uploaded).toBe(false);

    expect((await put(link)).status).toBe(200);

    const done = await complete(worker, PHOTO.first, { size_bytes: JPEG.length, sha256: SHA });
    expect(done.statusCode).toBe(200);
    const body = done.json();
    expect(body.photo_id).toBe(PHOTO.first);
    const row = await photoRow(PHOTO.first);
    expect(row).toMatchObject({
      upload_status: "uploaded",
      size_bytes: JPEG.length,
      sha256: SHA,
      retention_applied: true,
    });
    expect(new Date(body.expires_at)).toEqual(row?.expires_at);
    expect(new Date(body.uploaded_at)).toEqual(row?.uploaded_at);
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({ msg: "visits.photo_uploaded", photo_id: PHOTO.first }),
    );
    // ADR-0062 п. 8: the photo reaches the marts at its first `complete`.
    expect(await martEvents(h.db.ownerUrl, { mentions: PHOTO.first })).toEqual([
      {
        kind: "photo_completed",
        project_id: IDS.project,
        payload: { photo_id: PHOTO.first, local_date: "2026-10-15" },
      },
    ]);
  });

  test("repeated complete is idempotent: same answer, nothing changes", async () => {
    const before = await photoRow(PHOTO.first);
    const again = await complete(worker, PHOTO.first, {
      size_bytes: JPEG.length,
      sha256: SHA.toUpperCase(),
    });
    expect(again.statusCode).toBe(200);
    expect(new Date(again.json().uploaded_at)).toEqual(before?.uploaded_at);
    expect(await photoRow(PHOTO.first)).toEqual(before);
    expect(await martEvents(h.db.ownerUrl, { mentions: PHOTO.first })).toHaveLength(1);
  });

  test("complete of an uploaded photo with another size or SHA-256: 409 conflict", async () => {
    const before = await photoRow(PHOTO.first);
    const other = createHash("sha256").update("other").digest("hex");
    for (const body of [
      { size_bytes: 1, sha256: SHA },
      { size_bytes: JPEG.length, sha256: other },
    ]) {
      const res = await complete(worker, PHOTO.first, body);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ statusCode: 409, error: "Conflict", code: "conflict" });
    }
    expect(await photoRow(PHOTO.first)).toEqual(before);
  });

  test("upload-url of an uploaded photo (complete answer lost): 200 uploaded, no link", async () => {
    const res = await uploadUrl(worker, PHOTO.first);
    expect(res.statusCode).toBe(200);
    // ADR-0018 п. 1: nothing else in the answer, the stored file cannot be replaced.
    expect(res.json()).toEqual({ uploaded: true });
  });

  test("complete before the file is in storage: 409 not_uploaded, the photo stays pending", async () => {
    const res = await complete(worker, PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ statusCode: 409, code: "not_uploaded" });
    expect((await photoRow(PHOTO.shared))?.upload_status).toBe("pending");
  });

  test("complete with a size other than the stored object: 409 size_mismatch", async () => {
    const link = (await uploadUrl(worker, PHOTO.shared)).json();
    expect((await put(link)).status).toBe(200);
    const res = await complete(worker, PHOTO.shared, { size_bytes: JPEG.length + 1, sha256: SHA });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ statusCode: 409, code: "size_mismatch" });
    expect((await photoRow(PHOTO.shared))?.upload_status).toBe("pending");
    // The right size then goes through.
    const ok = await complete(worker, PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA });
    expect(ok.statusCode).toBe(200);
  });

  test("a PUT without the signed content type is refused by storage", async () => {
    const supervisor = await mobileToken(h, USERS.supervisor.email);
    const link = (await uploadUrl(supervisor, PHOTO.supervisor)).json();
    const res = await fetch(link.url, { method: "PUT", body: JPEG });
    expect(res.ok).toBe(false);
    const key = storageKey(IDS.project, "2026-10-15", VISIT.supervisor, PHOTO.supervisor);
    expect(await createS3PhotoStorage(minio.config).objectSize(key)).toBeUndefined();
    const typed = await fetch(link.url, { method: "PUT", headers: link.headers, body: JPEG });
    expect(typed.status).toBe(200);
  });

  test("malformed complete body: 400", async () => {
    for (const body of [
      {},
      { size_bytes: 0, sha256: SHA },
      { size_bytes: 10, sha256: "abc" },
      { size_bytes: 1.5, sha256: SHA },
    ]) {
      expect((await complete(worker, PHOTO.shared, body)).statusCode).toBe(400);
    }
  });
});

describe("S1-U2: refusals", () => {
  test("photo of a visit the server has not accepted (no such photo): 404 photo_not_found", async () => {
    const unknown = "0f000000-0000-4000-8000-0000000000ff";
    for (const res of [
      await uploadUrl(worker, unknown),
      await complete(worker, unknown, { size_bytes: JPEG.length, sha256: SHA }),
    ]) {
      expect(res.statusCode).toBe(404);
      expect(res.json()).toEqual({
        statusCode: 404,
        error: "Not Found",
        message: "No such photo of an accepted visit",
        code: "photo_not_found",
      });
    }
  });

  test("photo of another user's visit in the same project: 404", async () => {
    expect((await uploadUrl(worker, PHOTO.supervisor)).statusCode).toBe(404);
    expect(
      (await complete(worker, PHOTO.supervisor, { size_bytes: JPEG.length, sha256: SHA }))
        .statusCode,
    ).toBe(404);
  });

  test("a photo removed by a correction of its visit (ADR-0040 п. 3): 404", async () => {
    const removed = "0f000000-0000-4000-8000-0000000000fe";
    await query(
      h.db.ownerUrl,
      `INSERT INTO photo (id, tenant_id, project_id, visit_id, local_date, question_key, storage_key,
                          taken_at, source, removed_at)
       VALUES ($1, $2, $3, $4, '2026-10-15', 'shelf_photo_after', 'k', '2026-10-15 09:10+00',
               'camera', now())`,
      [removed, IDS.tenant, IDS.project, VISIT.worker],
    );
    for (const res of [
      await uploadUrl(worker, removed),
      await complete(worker, removed, { size_bytes: JPEG.length, sha256: SHA }),
    ]) {
      expect(res.statusCode).toBe(404);
      expect(res.json().code).toBe("photo_not_found");
    }
  });

  test("no token: 401; an admin token: 401", async () => {
    expect((await uploadUrl(undefined, PHOTO.shared)).statusCode).toBe(401);
    const admin = await h.app.inject({
      method: "POST",
      url: `${SURFACES.admin.prefix}/auth/login`,
      payload: { email: USERS.supervisor.email, password: PASSWORD },
    });
    expect((await uploadUrl(admin.json().access_token, PHOTO.shared)).statusCode).toBe(401);
  });
});

describe("S1-11: other projects are not reachable", () => {
  test("a project that is not the user's: 403, even for a photo id that exists there", async () => {
    for (const project of [IDS.otherProject, B.project]) {
      expect((await uploadUrl(worker, PHOTO.onlyB, project)).statusCode).toBe(403);
      expect(
        (await complete(worker, PHOTO.onlyB, { size_bytes: 1, sha256: SHA }, project)).statusCode,
      ).toBe(403);
    }
  });

  test("a photo id of project B asked in the user's own project: 404", async () => {
    const res = await uploadUrl(worker, PHOTO.onlyB);
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("photo_not_found");
  });

  test("the same photo id in two projects: each worker reaches only his own", async () => {
    // PHOTO.shared is uploaded in project A by now; in project B it is still pending.
    expect((await photoRow(PHOTO.shared))?.upload_status).toBe("uploaded");
    const workerB = await mobileToken(h, B.worker.email);
    const res = await uploadUrl(workerB, PHOTO.shared, B.project);
    expect(res.statusCode).toBe(200);
    expect(res.json().uploaded).toBe(false);
    expect(decodeURIComponent(new URL(res.json().url).pathname)).toContain(
      storageKey(B.project, "2026-10-16", VISIT.b, PHOTO.shared),
    );
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT upload_status FROM photo WHERE id = $1 AND project_id = $2",
      [PHOTO.shared, B.project],
    );
    expect(row?.upload_status).toBe("pending");
  });
});

describe("S1-U2: expired upload link", () => {
  let late: Harness;
  let storage: PhotoStorage;

  beforeAll(async () => {
    // A bucket of its own: the photo keys of the other database are the same.
    await minio.client.send(new CreateBucketCommand({ Bucket: "late" }));
    storage = createS3PhotoStorage({ ...minio.config, bucket: "late" });
    // Signed 20 minutes ago by the API clock: expired by the clock of storage.
    late = await harness(undefined, {
      seed: seedVisits,
      storage,
      start: new Date(Date.now() - 20 * 60_000),
    });
  });

  afterAll(async () => {
    await late?.close();
  });

  test("an expired link is refused by storage; a new link works", async () => {
    const ask = async () =>
      late.app.inject({
        method: "POST",
        url: photoUrl(PHOTO.first, "upload-url"),
        // A fresh token each time: the clock moves past the 15 minutes of an access token.
        headers: { authorization: `Bearer ${await mobileToken(late, USERS.fieldWorker.email)}` },
      });
    const key = storageKey(IDS.project, "2026-10-15", VISIT.worker, PHOTO.first);
    const old = (await ask()).json();
    expect(Date.parse(old.expires_at)).toBeLessThan(Date.now());
    expect((await put(old)).status).toBe(403);
    expect(await storage.objectSize(key)).toBeUndefined();

    late.advance(20 * 60);
    const fresh = (await ask()).json();
    expect((await put(fresh)).status).toBe(200);
    expect(await storage.objectSize(key)).toBe(JPEG.length);
  });
});

describe("photo storage is not configured", () => {
  let bare: Harness;

  beforeAll(async () => {
    bare = await harness(undefined, { seed: seedVisits });
  });

  afterAll(async () => {
    await bare?.close();
  });

  test("upload-url and complete answer 503", async () => {
    const token = await mobileToken(bare, USERS.fieldWorker.email);
    const auth = { authorization: `Bearer ${token}` };
    const asked = await bare.app.inject({
      method: "POST",
      url: photoUrl(PHOTO.first, "upload-url"),
      headers: auth,
    });
    expect(asked.statusCode).toBe(503);
    expect(asked.json().code).toBeUndefined();
    const done = await bare.app.inject({
      method: "POST",
      url: photoUrl(PHOTO.first, "complete"),
      headers: auth,
      payload: { size_bytes: 1, sha256: SHA },
    });
    expect(done.statusCode).toBe(503);
  });
});

describe("S3 photo storage", () => {
  test("a refusal other than a missing object is an error, not «no object»", async () => {
    const wrong = createS3PhotoStorage({ ...minio.config, secretAccessKey: "not-the-secret" });
    await expect(wrong.objectSize("any/key.jpg")).rejects.toThrow();
  });

  test("without an endpoint the AWS endpoint of the region is used", async () => {
    const aws = createS3PhotoStorage({
      ...minio.config,
      endpoint: undefined,
      region: "eu-central-1",
    });
    const link = await aws.uploadUrl("p/2026/10/v/f.jpg", new Date());
    expect(new URL(link.url).host).toBe("s3.eu-central-1.amazonaws.com");
  });
});

describe("concurrent complete of the same photo", () => {
  let raced: Harness;
  let sizeOf: (key: string) => Promise<number | undefined>;

  beforeAll(async () => {
    // Storage whose HEAD lets another `complete` win in between (as two requests of one device).
    const storage: PhotoStorage = {
      uploadUrl: () => Promise.reject(new Error("not used")),
      objectSize: (key) => sizeOf(key),
      downloadUrl: () => Promise.reject(new Error("not used")),
      deleteObject: () => Promise.reject(new Error("not used")),
      putObject: () => Promise.reject(new Error("not used")),
    };
    raced = await harness(undefined, { seed: seedVisits, storage });
  });

  afterAll(async () => {
    await raced?.close();
  });

  const winBy = (sha256: string) => async () => {
    await query(
      raced.db.ownerUrl,
      `UPDATE photo SET upload_status = 'uploaded', size_bytes = $2, sha256 = $3,
                        uploaded_at = now(), expires_at = now() + interval '1 month'
       WHERE id = $1 AND project_id = $4`,
      [PHOTO.first, JPEG.length, sha256, IDS.project],
    );
    return JPEG.length;
  };

  test("the loser answers as to a repeat: 200 with the same content, 409 with another", async () => {
    const token = await mobileToken(raced, USERS.fieldWorker.email);
    const send = (photo: string) =>
      raced.app.inject({
        method: "POST",
        url: photoUrl(photo, "complete"),
        headers: { authorization: `Bearer ${token}` },
        payload: { size_bytes: JPEG.length, sha256: SHA },
      });
    sizeOf = winBy(SHA);
    const same = await send(PHOTO.first);
    expect(same.statusCode).toBe(200);
    expect(same.json().photo_id).toBe(PHOTO.first);

    await query(
      raced.db.ownerUrl,
      `UPDATE photo SET upload_status = 'pending', size_bytes = NULL, sha256 = NULL,
                        uploaded_at = NULL, expires_at = NULL WHERE id = $1 AND project_id = $2`,
      [PHOTO.first, IDS.project],
    );
    sizeOf = winBy(createHash("sha256").update("another file").digest("hex"));
    const lost = await send(PHOTO.first);
    expect(lost.statusCode).toBe(409);
    expect(lost.json().code).toBe("conflict");
  });
});
