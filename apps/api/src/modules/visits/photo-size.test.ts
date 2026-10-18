// ADR-0020: the photo size limit against Postgres and MinIO in containers. `upload-url` with the
// file declared signs its length (storage accepts only a file of exactly this size) and refuses a
// size over the limit; `complete` deletes a stored object over the limit.
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, USERS } from "../../../test/auth-fixture.ts";
import { query } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import { mobileToken, PHOTO, seedVisits, storageKey, VISIT } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { createS3PhotoStorage, PHOTO_MAX_BYTES, type PhotoStorage } from "./index.ts";

const API = SURFACES.mobile.prefix;
const JPEG = Buffer.from("not really a jpeg, but bytes of a photo");
const sha = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const SHA = sha(JPEG);
const LARGE = Buffer.alloc(PHOTO_MAX_BYTES + 1, 0xff);

let minio: Minio;
let storage: PhotoStorage;
let h: Harness;
let worker: string;

beforeAll(async () => {
  minio = await startMinio();
  storage = createS3PhotoStorage(minio.config);
  // Storage checks signatures against real time: the API clock starts now.
  h = await harness(undefined, { seed: seedVisits, storage, start: new Date() });
  worker = await mobileToken(h, USERS.fieldWorker.email);
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

const keyOf = (photo: string) => storageKey(IDS.project, "2026-10-15", VISIT.worker, photo);

function uploadUrl(photo: string, body?: unknown) {
  return h.app.inject({
    method: "POST",
    url: `${API}/projects/${IDS.project}/photos/${photo}/upload-url`,
    headers: { authorization: `Bearer ${worker}` },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

function complete(photo: string, body: { size_bytes: number; sha256: string }) {
  return h.app.inject({
    method: "POST",
    url: `${API}/projects/${IDS.project}/photos/${photo}/complete`,
    headers: { authorization: `Bearer ${worker}` },
    payload: body,
  });
}

/**
 * PUT of `body` by the link. `content-length` is the real length of the body (fetch sets it), as
 * the signed one would be checked against a device that sends another file.
 */
function put(link: { url: string; headers: Record<string, string> }, body: Buffer) {
  const { "content-length": _signed, ...headers } = link.headers;
  return fetch(link.url, { method: "PUT", headers, body });
}

async function status(photo: string) {
  const [row] = await query(
    h.db.ownerUrl,
    "SELECT upload_status FROM photo WHERE id = $1 AND project_id = $2",
    [photo, IDS.project],
  );
  return row?.upload_status;
}

describe("ADR-0020: upload-url with the file declared", () => {
  test("the limit is 2 MB", () => {
    expect(PHOTO_MAX_BYTES).toBe(2 * 1024 * 1024);
  });

  test("a size over the limit: 422 too_large, no link, the photo stays pending", async () => {
    const res = await uploadUrl(PHOTO.first, { size_bytes: PHOTO_MAX_BYTES + 1, sha256: SHA });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      statusCode: 422,
      error: "Unprocessable Entity",
      message: "The photo file is larger than 2 MB",
      code: "too_large",
    });
    expect(await status(PHOTO.first)).toBe("pending");
  });

  test("a size of exactly the limit gets a link", async () => {
    const res = await uploadUrl(PHOTO.first, { size_bytes: PHOTO_MAX_BYTES, sha256: SHA });
    expect(res.statusCode).toBe(200);
    expect(res.json().headers["content-length"]).toBe(String(PHOTO_MAX_BYTES));
  });

  test("the link signs the length: storage refuses another length, takes the declared one", async () => {
    const res = await uploadUrl(PHOTO.first, { size_bytes: JPEG.length, sha256: SHA });
    expect(res.statusCode).toBe(200);
    const link = res.json();
    expect(link.uploaded).toBe(false);
    expect(link.headers).toEqual({
      "content-type": "image/jpeg",
      "content-length": String(JPEG.length),
    });
    const signed = new URL(link.url).searchParams.get("X-Amz-SignedHeaders")?.split(";");
    expect(signed).toEqual(expect.arrayContaining(["content-length", "content-type"]));
    // No SHA-256 check by storage until staging confirms B2 supports it (ADR-0020 п. 2).
    expect(signed).not.toContain("x-amz-checksum-sha256");

    for (const other of [Buffer.concat([JPEG, Buffer.from("!")]), JPEG.subarray(1)]) {
      expect((await put(link, other)).ok).toBe(false);
      expect(await storage.objectSize(keyOf(PHOTO.first))).toBeUndefined();
    }

    expect((await put(link, JPEG)).status).toBe(200);
    const done = await complete(PHOTO.first, { size_bytes: JPEG.length, sha256: SHA });
    expect(done.statusCode).toBe(200);
    expect(await status(PHOTO.first)).toBe("uploaded");
  });

  test("an uploaded photo answers uploaded: true whatever size is declared", async () => {
    const res = await uploadUrl(PHOTO.first, { size_bytes: PHOTO_MAX_BYTES + 1, sha256: SHA });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ uploaded: true });
  });

  test("no such photo comes before the size: 404 photo_not_found", async () => {
    const unknown = "0f000000-0000-4000-8000-0000000000ff";
    const res = await uploadUrl(unknown, { size_bytes: PHOTO_MAX_BYTES + 1, sha256: SHA });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("photo_not_found");
  });

  test("a malformed body: 400", async () => {
    for (const body of [
      {},
      { size_bytes: 0, sha256: SHA },
      { size_bytes: 10, sha256: "abc" },
      { size_bytes: 1.5, sha256: SHA },
    ]) {
      expect((await uploadUrl(PHOTO.shared, body)).statusCode).toBe(400);
    }
  });

  test("without a body: the link of 1.7, the length is not signed", async () => {
    const res = await uploadUrl(PHOTO.shared);
    expect(res.statusCode).toBe(200);
    const link = res.json();
    expect(link.headers).toEqual({ "content-type": "image/jpeg" });
    expect(new URL(link.url).searchParams.get("X-Amz-SignedHeaders")).not.toContain(
      "content-length",
    );
  });
});

describe("ADR-0020: complete of a stored object over the limit", () => {
  /** A link without a body (no signed length) lets a large file into storage. */
  async function uploadLarge(photo: string) {
    const link = (await uploadUrl(photo)).json();
    expect((await put(link, LARGE)).status).toBe(200);
    expect(await storage.objectSize(keyOf(photo))).toBe(LARGE.length);
  }

  test("422 too_large, the object is deleted, the photo stays pending", async () => {
    await uploadLarge(PHOTO.shared);
    const res = await complete(PHOTO.shared, { size_bytes: LARGE.length, sha256: sha(LARGE) });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ statusCode: 422, code: "too_large" });
    expect(await storage.objectSize(keyOf(PHOTO.shared))).toBeUndefined();
    expect(await status(PHOTO.shared)).toBe("pending");
    expect(h.sink.lines).toContainEqual(
      expect.objectContaining({
        msg: "visits.photo_too_large",
        photo_id: PHOTO.shared,
        size_bytes: LARGE.length,
      }),
    );
  });

  test("too_large comes before size_mismatch: the large object never stays", async () => {
    await uploadLarge(PHOTO.shared);
    const res = await complete(PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("too_large");
    expect(await storage.objectSize(keyOf(PHOTO.shared))).toBeUndefined();
  });

  test("after the refusal no object: not_uploaded; a file within the limit then goes through", async () => {
    const missing = await complete(PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA });
    expect(missing.statusCode).toBe(409);
    expect(missing.json().code).toBe("not_uploaded");
    const link = (await uploadUrl(PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA })).json();
    expect((await put(link, JPEG)).status).toBe(200);
    const done = await complete(PHOTO.shared, { size_bytes: JPEG.length, sha256: SHA });
    expect(done.statusCode).toBe(200);
  });
});
