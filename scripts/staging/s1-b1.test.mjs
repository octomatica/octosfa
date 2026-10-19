// Acceptance script S1-B1 (scripts/staging/s1-b1.mjs) without a network: SigV4 on the vectors of
// the AWS documentation, pure helpers, and the whole run against a fake API and a fake B2.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  amzDate,
  buildVisit,
  checksumVerdict,
  exitCode,
  formatTable,
  keyFromUploadUrl,
  main,
  makeJpeg,
  mask,
  parseEnv,
  presign,
  s3ErrorCode,
  sha256Base64,
  sha256Hex,
  signingKey,
  uriEncode,
} from "./s1-b1.mjs";

const demoTemplate = JSON.parse(
  readFileSync(new URL("../../demo/visit-template.json", import.meta.url), "utf8"),
);

// ---------------------------------------------------------------- SigV4

test("signingKey: vector of the IAM documentation", () => {
  const key = signingKey(
    "wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY",
    "20150830",
    "us-east-1",
    "iam",
  );
  assert.equal(
    key.toString("hex"),
    "c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9",
  );
});

test("presign: presigned GET of the S3 documentation (examplebucket/test.txt)", () => {
  const { url, signature } = presign({
    method: "GET",
    host: "examplebucket.s3.amazonaws.com",
    path: "/test.txt",
    accessKeyId: "AKIAIOSFODNN7EXAMPLE",
    secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
    region: "us-east-1",
    date: new Date("2013-05-24T00:00:00Z"),
    expires: 86400,
  });
  assert.equal(signature, "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
  assert.equal(
    url,
    "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
      "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request" +
      "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host" +
      `&X-Amz-Signature=${signature}`,
  );
});

test("presign: signed headers are lowercased, sorted and part of the signature", () => {
  const base = {
    method: "PUT",
    host: "s3.example.com",
    path: "/bucket/a b/photo.jpg",
    accessKeyId: "ID",
    secretAccessKey: fake("sig"),
    region: "r1",
    date: new Date("2026-10-19T10:00:00Z"),
  };
  const a = presign({
    ...base,
    headers: { "Content-Type": "image/jpeg", "x-amz-checksum-sha256": "Zm9v" },
  });
  assert.match(a.canonicalRequest, /^PUT\n\/bucket\/a%20b\/photo\.jpg\n/);
  assert.match(a.url, /X-Amz-SignedHeaders=content-type%3Bhost%3Bx-amz-checksum-sha256/);
  const b = presign({
    ...base,
    headers: { "Content-Type": "image/jpeg", "x-amz-checksum-sha256": "YmFy" },
  });
  assert.notEqual(a.signature, b.signature);
});

test("uriEncode and amzDate", () => {
  assert.equal(uriEncode("a/b c!*'()~"), "a%2Fb%20c%21%2A%27%28%29~");
  assert.equal(uriEncode("a/b c", false), "a/b%20c");
  assert.equal(amzDate(new Date("2013-05-24T01:02:03.456Z")), "20130524T010203Z");
});

// ---------------------------------------------------------------- helpers

test("makeJpeg: valid frame, requested length, same length with other content", () => {
  const a = makeJpeg({ padding: 64, fill: 0x41 });
  const b = makeJpeg({ padding: 64, fill: 0x42 });
  assert.equal(a[0], 0xff);
  assert.equal(a[1], 0xd8);
  assert.equal(a.at(-2), 0xff);
  assert.equal(a.at(-1), 0xd9);
  assert.equal(a.length, b.length);
  assert.notEqual(sha256Hex(a), sha256Hex(b));
  assert.equal(makeJpeg({ padding: 65 }).length, a.length + 1);
  assert.notEqual(sha256Hex(makeJpeg()), sha256Hex(makeJpeg()));
  assert.equal(sha256Base64(Buffer.from("")), "47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=");
});

test("parseEnv: defaults, trimming, missing names", () => {
  const empty = parseEnv({});
  assert.equal(empty.apiUrl, "https://api.staging.sfa.octomatica.io");
  assert.deepEqual(empty.missingDemo, ["DEMO_LOGIN", "DEMO_PASSWORD"]);
  assert.equal(empty.b2, undefined);
  assert.equal(empty.missingB2.length, 5);

  const full = parseEnv({
    STAGING_API_URL: "https://api.example.test/",
    DEMO_LOGIN: " demo2@example.com ",
    DEMO_PASSWORD: "pw",
    B2_ENDPOINT: "https://s3.us-west-004.backblazeb2.com/",
    B2_REGION: "us-west-004",
    B2_BUCKET: "bkt",
    B2_KEY_ID: "kid",
    B2_APP_KEY: "key",
  });
  assert.equal(full.apiUrl, "https://api.example.test");
  assert.equal(full.login, "demo2@example.com");
  assert.deepEqual(full.missingDemo, []);
  assert.equal(full.b2.host, "s3.us-west-004.backblazeb2.com");
  assert.equal(parseEnv({ B2_BUCKET: "x", B2_REGION: "" }).missingB2.includes("B2_REGION"), true);
});

test("keyFromUploadUrl: path-style and virtual-hosted", () => {
  assert.equal(
    keyFromUploadUrl("https://s3.b2.example/bkt/p/2026/10/v/ph.jpg?X-Amz-Signature=1", "bkt"),
    "p/2026/10/v/ph.jpg",
  );
  assert.equal(
    keyFromUploadUrl("https://bkt.s3.b2.example/p/2026/10/v/ph.jpg?X-Amz-Signature=1", "bkt"),
    "p/2026/10/v/ph.jpg",
  );
  assert.equal(keyFromUploadUrl("https://h.example/bkt/k.jpg", undefined), "bkt/k.jpg");
});

test("s3ErrorCode and mask", () => {
  assert.equal(
    s3ErrorCode("<Error><Code>BadDigest</Code><Message>x</Message></Error>"),
    "BadDigest",
  );
  assert.equal(s3ErrorCode("not xml"), undefined);
  assert.equal(
    mask("token abc12345 and abc12345", ["abc12345", "", undefined, "ab"]),
    "token *** and ***",
  );
});

test("checksumVerdict: checked, not checked, inconclusive", () => {
  const checked = checksumVerdict({ status: 200 }, { status: 400, code: "BadDigest" });
  assert.equal(checked.kind, "checked");
  assert.match(checked.text, /^B2 проверяет x-amz-checksum-sha256/);
  assert.match(checked.text, /HTTP 200.*HTTP 400.*BadDigest/);

  const notChecked = checksumVerdict({ status: 200 }, { status: 200 });
  assert.equal(notChecked.kind, "not_checked");
  assert.match(notChecked.text, /^B2 не проверяет x-amz-checksum-sha256/);

  assert.equal(checksumVerdict({ status: 403 }, { status: 403 }).kind, "inconclusive");
  assert.equal(checksumVerdict({ status: 200 }, { status: 0 }).kind, "inconclusive");
});

test("buildVisit: demo template gives photos for required photo questions", () => {
  let n = 0;
  const newId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
  const now = new Date("2026-10-19T10:00:00Z");
  const v = buildVisit({
    outletId: "o1",
    config: { ...demoTemplate, config_version: 7 },
    now,
    newId,
  });
  assert.equal(v.templateKey, "merch_visit");
  assert.equal(v.body.config_version, 7);
  assert.equal(v.photoIds.length, 2);
  assert.deepEqual(
    v.body.answers.map((a) => a.key),
    ["shelf_photo_before", "planogram_compliant", "pos_materials_present", "shelf_photo_after"],
  );
  assert.deepEqual(v.body.answers[0].value, [v.photoIds[0]]);
  assert.equal(v.body.photos[1].question_key, "shelf_photo_after");
  assert.equal(v.body.revision, 1);
});

test("buildVisit: refuses what it cannot answer", () => {
  const cfg = (question, block = {}) => ({
    config_version: 1,
    templates: [
      {
        key: "t",
        blocks: [
          { key: "b", required: true, repeat: { mode: "single" }, questions: [question], ...block },
        ],
      },
    ],
  });
  const now = new Date();
  assert.throws(() => buildVisit({ outletId: "o", config: {}, now }), /нет шаблонов/);
  assert.throws(
    () =>
      buildVisit({ outletId: "o", config: cfg({ key: "n", type: "number", required: true }), now }),
    /тип number/,
  );
  assert.throws(
    () =>
      buildVisit({
        outletId: "o",
        config: cfg({ key: "p", type: "photo", required: true }, { repeat: { mode: "multi" } }),
        now,
      }),
    /режим повтора/,
  );
  assert.throws(
    () =>
      buildVisit({
        outletId: "o",
        config: cfg({ key: "p", type: "photo", required: true, visible_if: {} }),
        now,
      }),
    /условия/,
  );
  assert.throws(
    () =>
      buildVisit({
        outletId: "o",
        config: cfg({ key: "b", type: "boolean", required: true }),
        now,
      }),
    /нет обязательных вопросов с фото/,
  );
});

test("formatTable and exitCode", () => {
  const rows = [
    { name: "one", status: "PASS", detail: "HTTP 200" },
    { name: "second check", status: "SKIP", detail: "" },
  ];
  const text = formatTable(rows);
  assert.match(text, /^PASS {2}one {11}HTTP 200$/m);
  assert.match(text, /^SKIP {2}second check$/m);
  assert.equal(exitCode(rows), 0);
  assert.equal(exitCode([...rows, { name: "x", status: "FAIL", detail: "" }]), 1);
});

// ---------------------------------------------------------------- the whole run on fakes

/** Fake credentials derived at run time: nothing that looks like a secret is stored in the file. */
const fake = (label) => sha256Hex(`fake-${label}`).slice(0, 20);

const B2 = {
  B2_ENDPOINT: "https://s3.fake-b2.test",
  B2_REGION: "fake-1",
  B2_BUCKET: "bkt",
  B2_KEY_ID: fake("key-id"),
  B2_APP_KEY: fake("app-key"),
};
const ENV = { DEMO_LOGIN: "demo2@example.com", DEMO_PASSWORD: fake("password") };
const ACCESS_TOKEN = fake("access");
const REFRESH_TOKEN = fake("refresh");
const PROJECT = "11111111-1111-4111-8111-111111111111";

/**
 * Fake API + fake B2. Options: `checksum` (x-amz-checksum-sha256 is checked), `maxBytes` (limit of
 * `upload-url`). Signed content-length is enforced through the signature, as at MinIO and B2.
 * Signatures of presigned URLs are recomputed from the request, as the server would.
 */
function fakeWorld({ checksum = true, maxBytes = 2 * 1024 * 1024 } = {}) {
  const objects = new Map(); // "bkt/key" -> Buffer
  const log = [];
  const links = new Map(); // photo id -> declared size
  const response = (status, body, type = "application/json") =>
    new Response(status === 204 ? null : typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers: { "content-type": type },
    });

  const verifySignature = (url, method, headers, bodyLength) => {
    const u = new URL(url);
    const signedNames = u.searchParams
      .get("X-Amz-SignedHeaders")
      .split(";")
      .filter((n) => n !== "host");
    const sent = { ...headers, "content-length": String(bodyLength) };
    const signed = Object.fromEntries(signedNames.map((n) => [n, sent[n]]));
    const date = u.searchParams.get("X-Amz-Date");
    const again = presign({
      method,
      host: u.host,
      path: decodeURIComponent(u.pathname),
      headers: signed,
      accessKeyId: B2.B2_KEY_ID,
      secretAccessKey: B2.B2_APP_KEY,
      region: B2.B2_REGION,
      date: new Date(
        `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`,
      ),
    });
    return again.signature === u.searchParams.get("X-Amz-Signature");
  };

  const xml = (code) => response(403, `<Error><Code>${code}</Code></Error>`, "application/xml");

  async function fetchFn(url, init) {
    const u = new URL(url);
    const method = init.method;
    const headers = Object.fromEntries(
      Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    const bodyText = typeof init.body === "string" ? init.body : undefined;
    log.push(`${method} ${u.host}${u.pathname}`);

    if (u.host === "api.fake.test") {
      if (u.pathname.endsWith("/auth/login")) {
        return response(200, {
          access_token: ACCESS_TOKEN,
          refresh_token: REFRESH_TOKEN,
          project: { id: PROJECT, name: "Demo Merch" },
        });
      }
      assert.equal(headers.authorization, `Bearer ${ACCESS_TOKEN}`);
      if (u.pathname.endsWith("/sync/pull")) {
        return response(200, {
          config_version: 3,
          streams: {
            outlets: {
              records: [
                { id: "22222222-2222-4222-8222-222222222222", active: false },
                { id: "33333333-3333-4333-8333-333333333333", active: true },
              ],
              has_more: false,
            },
          },
        });
      }
      if (u.pathname.endsWith("/config/3")) return response(200, demoTemplate);
      if (method === "PUT" && u.pathname.includes("/visits/")) {
        assert.ok(headers["x-device-time"]);
        const body = JSON.parse(bodyText);
        assert.equal(body.outlet_id, "33333333-3333-4333-8333-333333333333");
        assert.equal(body.config_version, 3);
        return response(201, { missing_photo_ids: body.photos.map((p) => p.id) });
      }
      const photo = /photos\/([^/]+)\/(upload-url|complete)$/.exec(u.pathname);
      if (photo) {
        const [, id, action] = photo;
        const body = JSON.parse(bodyText);
        if (action === "upload-url") {
          if (body.size_bytes > maxBytes) {
            return response(422, {
              statusCode: 422,
              error: "Unprocessable Entity",
              message: "too large",
              code: "too_large",
            });
          }
          links.set(id, body.size_bytes);
          const p = presign({
            method: "PUT",
            host: "s3.fake-b2.test",
            path: `/bkt/proj/${id}.jpg`,
            headers: { "content-type": "image/jpeg", "content-length": String(body.size_bytes) },
            accessKeyId: B2.B2_KEY_ID,
            secretAccessKey: B2.B2_APP_KEY,
            region: B2.B2_REGION,
            date: new Date(),
          });
          return response(200, {
            uploaded: false,
            url: p.url,
            headers: { "content-type": "image/jpeg", "content-length": String(body.size_bytes) },
            expires_at: "2099-01-01T00:00:00Z",
          });
        }
        const stored = objects.get(`bkt/proj/${id}.jpg`);
        if (!stored) return response(409, { code: "not_uploaded" });
        return response(200, { photo_id: id });
      }
      return response(404, {});
    }

    assert.equal(u.host, "s3.fake-b2.test");
    const body = init.body ? Buffer.from(init.body) : Buffer.alloc(0);
    const objectKey = decodeURIComponent(u.pathname).slice(1);
    if (method === "DELETE") {
      assert.ok(verifySignature(url, "DELETE", headers, 0), "DELETE signature");
      objects.delete(objectKey);
      return response(204);
    }
    assert.equal(method, "PUT");
    if (!verifySignature(url, "PUT", headers, body.length)) return xml("SignatureDoesNotMatch");
    if (
      checksum &&
      headers["x-amz-checksum-sha256"] !== undefined &&
      headers["x-amz-checksum-sha256"] !== sha256Base64(body)
    ) {
      return response(400, "<Error><Code>BadDigest</Code></Error>", "application/xml");
    }
    objects.set(objectKey, body);
    return response(200, "");
  }
  return { fetchFn, objects, log };
}

/** A fake that does not enforce the signed length: `verifySignature` uses the real body length, so
 * a wrong-length body fails the signature exactly as at B2. */
async function run(env, world) {
  const lines = [];
  const code = await main(env, {
    fetchFn: world.fetchFn,
    out: (l) => lines.push(l),
    now: new Date("2026-10-19T10:00:00Z"),
  });
  return { code, text: lines.join("\n") };
}

test("run: all green, B2 checks the checksum, objects are removed, no secrets printed", async () => {
  const world = fakeWorld();
  const { code, text } = await run(
    { ...ENV, ...B2, STAGING_API_URL: "https://api.fake.test" },
    world,
  );
  assert.equal(code, 0, text);
  assert.match(text, /PASS {2}upload-url больше 2 МБ: 422 too_large, ссылки нет/);
  assert.match(text, /PASS {2}Файл другой длины по ссылке отклонён/);
  assert.match(text, /PASS {2}Объекта в бакете нет/);
  assert.match(text, /PASS {2}complete: 200/);
  assert.match(text, /Вердикт: B2 проверяет x-amz-checksum-sha256/);
  assert.match(text, /Итог: PASS/);
  assert.match(text, /Тестовые объекты удалены: 3/);
  assert.equal(world.objects.size, 0);
  for (const secret of [
    ENV.DEMO_PASSWORD,
    B2.B2_APP_KEY,
    B2.B2_KEY_ID,
    ACCESS_TOKEN,
    REFRESH_TOKEN,
    "X-Amz-Signature",
    "X-Amz-Credential",
  ]) {
    assert.equal(text.includes(secret), false, `printed ${secret}`);
  }
});

test("run: B2 that does not check the checksum is a verdict, not a failure", async () => {
  const world = fakeWorld({ checksum: false });
  const { code, text } = await run(
    { ...ENV, ...B2, STAGING_API_URL: "https://api.fake.test" },
    world,
  );
  assert.equal(code, 0, text);
  assert.match(text, /Вердикт: B2 не проверяет x-amz-checksum-sha256 \(.*HTTP 200.*HTTP 200\)/);
  assert.equal(world.objects.size, 0);
});

test("run: without B2 variables step 2 is skipped, said aloud, left objects named", async () => {
  const world = fakeWorld();
  const { code, text } = await run({ ...ENV, STAGING_API_URL: "https://api.fake.test" }, world);
  assert.equal(code, 0, text);
  assert.match(
    text,
    /SKIP {2}Шаг 2 \(контрольная сумма\).*B2_ENDPOINT, B2_REGION, B2_BUCKET, B2_KEY_ID, B2_APP_KEY/,
  );
  assert.match(text, /Шаг 2 пропущен/);
  assert.match(text, /Тестовые объекты остались в бакете/);
  assert.match(text, /bkt\/proj\/.*\.jpg/);
  assert.equal(world.objects.size, 1);
});

test("run: no demo credentials is a configuration error with names only", async () => {
  const world = fakeWorld();
  const { code, text } = await run({ DEMO_LOGIN: "x@example.com" }, world);
  assert.equal(code, 2);
  assert.match(text, /Не заданы переменные: DEMO_PASSWORD/);
  assert.deepEqual(world.log, []);
});

test("run: a wrong login fails step 1 and the script still reports step 2", async () => {
  const world = fakeWorld();
  const failing = async (url, init) =>
    String(url).endsWith("/auth/login")
      ? new Response('{"statusCode":401}', { status: 401 })
      : world.fetchFn(url, init);
  const lines = [];
  const code = await main(
    { ...ENV, ...B2, STAGING_API_URL: "https://api.fake.test" },
    { fetchFn: failing, out: (l) => lines.push(l), now: new Date("2026-10-19T10:00:00Z") },
  );
  const text = lines.join("\n");
  assert.equal(code, 1);
  assert.match(text, /FAIL {2}Визит demo2 принят API.*вход demo2: HTTP 401/);
  assert.match(text, /Вердикт: B2 проверяет/);
  assert.match(text, /Итог: FAIL/);
});

test("run: a storage that accepts a file of another length fails the size check", async () => {
  const world = fakeWorld();
  // Storage that ignores the signed length and signature: every PUT of the upload link succeeds.
  const lax = async (url, init) => {
    const u = new URL(url);
    if (
      u.host === "s3.fake-b2.test" &&
      init.method === "PUT" &&
      u.pathname.startsWith("/bkt/proj/")
    ) {
      world.objects.set(decodeURIComponent(u.pathname).slice(1), Buffer.from(init.body));
      return new Response("", { status: 200 });
    }
    return world.fetchFn(url, init);
  };
  const lines = [];
  const code = await main(
    { ...ENV, STAGING_API_URL: "https://api.fake.test" },
    { fetchFn: lax, out: (l) => lines.push(l), now: new Date() },
  );
  const text = lines.join("\n");
  assert.equal(code, 1);
  assert.match(text, /FAIL {2}Файл другой длины по ссылке отклонён/);
  assert.match(text, /FAIL {2}Объекта в бакете нет/);
});

test("run: upload-url over the limit that returns a link fails", async () => {
  const world = fakeWorld({ maxBytes: Number.MAX_SAFE_INTEGER });
  const { code, text } = await run({ ...ENV, STAGING_API_URL: "https://api.fake.test" }, world);
  assert.equal(code, 1);
  assert.match(text, /FAIL {2}upload-url больше 2 МБ/);
});

test("run: network failure is reported by kind only", async () => {
  const lines = [];
  const code = await main(
    { ...ENV, STAGING_API_URL: "https://api.fake.test" },
    {
      fetchFn: async () => {
        throw Object.assign(new TypeError("fetch failed https://secret.example/?token=abc"), {
          cause: { code: "ECONNREFUSED" },
        });
      },
      out: (l) => lines.push(l),
      now: new Date(),
    },
  );
  const text = lines.join("\n");
  assert.equal(code, 1);
  assert.match(text, /вход demo2: HTTP 0 ECONNREFUSED/);
  assert.equal(text.includes("secret.example"), false);
});
