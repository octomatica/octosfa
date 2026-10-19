#!/usr/bin/env node
// Acceptance S1-B1 (docs/scenarios/slice-1.md, ADR-0020): size and checksum of a photo on the real
// B2 bucket of staging. No dependencies: fetch and node:crypto only.
//
//   DEMO_LOGIN=… DEMO_PASSWORD=… [B2_ENDPOINT=… B2_REGION=… B2_BUCKET=… B2_KEY_ID=… B2_APP_KEY=…] \
//     node scripts/staging/s1-b1.mjs
//
// Step 1 (size, API only): a visit of demo2 with photos, `upload-url` with {size_bytes, sha256}, a
// file of another length is refused and does not appear, a file of the declared length uploads and
// `complete` answers 200, more than 2 MB is 422 `too_large` without a link.
// Step 2 (checksum, needs the B2 variables): a presigned PUT signed by hand (SigV4) together with
// `x-amz-checksum-sha256`; a file of the declared length but other content shows whether B2 checks it.
//
// Secrets, tokens and presigned links (they are credentials) are never printed: only statuses and
// error codes. Everything printed also passes through `mask`.
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

export const DEFAULT_API_URL = "https://api.staging.sfa.octomatica.io";
/** ADR-0020 п. 1: PHOTO_MAX_BYTES of the API. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;
const PRESIGN_TTL_SECONDS = 300;

/** 1x1 JPEG; the script adds a random comment segment so that every run has its own file. */
const TINY_JPEG_BASE64 =
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

// ---------------------------------------------------------------- hashing and files

export const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");
export const sha256Base64 = (data) => createHash("sha256").update(data).digest("base64");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

/**
 * A small valid JPEG: the 1x1 image plus a COM segment of `padding` random bytes. With `fill` the
 * comment is that byte repeated: two files of the same length and different content.
 */
export function makeJpeg({ padding = 64, fill } = {}) {
  const raw = Buffer.from(TINY_JPEG_BASE64, "base64");
  const base =
    raw.at(-2) === 0xff && raw.at(-1) === 0xd9
      ? raw
      : Buffer.concat([raw, Buffer.from([0xff, 0xd9])]);
  const body = fill === undefined ? randomBytes(padding) : Buffer.alloc(padding, fill);
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0]), body]);
  com.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([base.subarray(0, 2), com, base.subarray(2)]);
}

// ---------------------------------------------------------------- AWS Signature V4 (presigned URL)

/** RFC 3986 encoding of AWS: everything but A-Z a-z 0-9 - _ . ~ (and `/` when `slash` is false). */
export function uriEncode(value, slash = true) {
  const out = encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return slash ? out : out.replaceAll("%2F", "/");
}

export const amzDate = (date) => date.toISOString().replace(/[-:]|\.\d{3}/g, "");

export function signingKey(secretAccessKey, day, region, service) {
  const kDate = hmac(`AWS4${secretAccessKey}`, day);
  return hmac(hmac(hmac(kDate, region), service), "aws4_request");
}

/**
 * Presigned URL of a request (query-string SigV4, payload UNSIGNED-PAYLOAD). `headers` are signed
 * besides `host` and must be sent with the request exactly (lowercase names). Returns the URL and
 * the intermediate strings, which the tests compare with the vectors of the AWS documentation.
 */
export function presign({
  method,
  host,
  path,
  headers = {},
  accessKeyId,
  secretAccessKey,
  region,
  service = "s3",
  date,
  expires = PRESIGN_TTL_SECONDS,
}) {
  const stamp = amzDate(date);
  const day = stamp.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const signed = {
    host,
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
  };
  const names = Object.keys(signed).sort();
  const query = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": names.join(";"),
  };
  const canonicalQuery = Object.entries(query)
    .map(([k, v]) => [uriEncode(k), uriEncode(v)])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  const canonicalPath = path
    .split("/")
    .map((s) => uriEncode(s))
    .join("/");
  const canonicalHeaders = names
    .map((n) => `${n}:${String(signed[n]).trim().replace(/\s+/g, " ")}\n`)
    .join("");
  const canonicalRequest = [
    method,
    canonicalPath,
    canonicalQuery,
    canonicalHeaders,
    names.join(";"),
    "UNSIGNED-PAYLOAD",
  ].join("\n");
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256Hex(canonicalRequest)].join("\n");
  const signature = createHmac("sha256", signingKey(secretAccessKey, day, region, service))
    .update(stringToSign)
    .digest("hex");
  return {
    url: `https://${host}${canonicalPath}?${canonicalQuery}&X-Amz-Signature=${signature}`,
    signature,
    canonicalRequest,
    stringToSign,
  };
}

// ---------------------------------------------------------------- pure helpers

/** Environment → settings. `missingB2` lists names of unset B2 variables (never values). */
export function parseEnv(env) {
  const get = (name) => {
    const v = env[name];
    return v === undefined || v.trim() === "" ? undefined : v.trim();
  };
  const b2Names = ["B2_ENDPOINT", "B2_REGION", "B2_BUCKET", "B2_KEY_ID", "B2_APP_KEY"];
  const missingB2 = b2Names.filter((n) => get(n) === undefined);
  const endpoint = get("B2_ENDPOINT");
  return {
    apiUrl: (get("STAGING_API_URL") ?? DEFAULT_API_URL).replace(/\/+$/, ""),
    login: get("DEMO_LOGIN"),
    password: get("DEMO_PASSWORD"),
    missingDemo: ["DEMO_LOGIN", "DEMO_PASSWORD"].filter((n) => get(n) === undefined),
    missingB2,
    b2:
      missingB2.length === 0
        ? {
            host: endpoint.replace(/^https?:\/\//, "").replace(/\/+$/, ""),
            region: get("B2_REGION"),
            bucket: get("B2_BUCKET"),
            accessKeyId: get("B2_KEY_ID"),
            secretAccessKey: get("B2_APP_KEY"),
          }
        : undefined,
  };
}

/** Object key from a presigned upload URL (path-style: the bucket is the first path segment). */
export function keyFromUploadUrl(url, bucket) {
  const u = new URL(url);
  const path = decodeURIComponent(u.pathname).replace(/^\//, "");
  if (bucket && !u.hostname.startsWith(`${bucket}.`) && path.startsWith(`${bucket}/`)) {
    return path.slice(bucket.length + 1);
  }
  return path;
}

/** `<Code>` of an S3 error body, or undefined. */
export const s3ErrorCode = (text) => /<Code>([^<]+)<\/Code>/.exec(text ?? "")?.[1];

const isOk = (status) => status >= 200 && status < 300;

/**
 * Verdict of the checksum step from the two PUTs: `control` carries the right content, `mismatch`
 * the content of the declared length that differs from the signed checksum (status 0 — no answer).
 */
export function checksumVerdict(control, mismatch) {
  const codes = `PUT with the right file: HTTP ${control.status}, PUT with other content: HTTP ${mismatch.status}`;
  if (!isOk(control.status)) {
    return {
      kind: "inconclusive",
      text: `Не удалось определить: контрольная загрузка с верным содержимым отклонена (${codes})`,
    };
  }
  if (mismatch.status === 0) {
    return { kind: "inconclusive", text: `Не удалось определить: нет ответа B2 (${codes})` };
  }
  if (isOk(mismatch.status)) {
    return { kind: "not_checked", text: `B2 не проверяет x-amz-checksum-sha256 (${codes})` };
  }
  return {
    kind: "checked",
    text: `B2 проверяет x-amz-checksum-sha256 (${codes}${mismatch.code ? `, ${mismatch.code}` : ""})`,
  };
}

/**
 * Body of the smallest visit that the template accepts: required blocks, in them required boolean
 * and photo questions. Other question types are not supported by the script: it says so.
 */
export function buildVisit({ outletId, config, now, newId = randomUUID }) {
  const template = config?.templates?.[0];
  if (!template) throw new Error("в конфигурации нет шаблонов визита");
  const answers = [];
  const photos = [];
  for (const block of template.blocks) {
    if (block.required !== true) continue;
    if (block.repeat?.mode !== "single") {
      throw new Error(
        `блок ${block.key}: режим повтора ${block.repeat?.mode} скрипт не поддерживает`,
      );
    }
    for (const q of block.questions) {
      if (q.required !== true) continue;
      if (q.visible_if !== undefined)
        throw new Error(`вопрос ${q.key}: условия скрипт не поддерживает`);
      if (q.type === "boolean") {
        answers.push({ key: q.key, value: true });
      } else if (q.type === "photo") {
        const ids = Array.from({ length: Math.max(1, q.min_count ?? 1) }, () => newId());
        answers.push({ key: q.key, value: ids });
        for (const id of ids) {
          photos.push({
            id,
            question_key: q.key,
            taken_at: now.toISOString(),
            location: null,
            source: "camera",
          });
        }
      } else {
        throw new Error(`вопрос ${q.key}: тип ${q.type} скрипт не поддерживает`);
      }
    }
  }
  if (photos.length === 0) throw new Error("в шаблоне нет обязательных вопросов с фото");
  return {
    templateKey: template.key,
    photoIds: photos.map((p) => p.id),
    body: {
      outlet_id: outletId,
      config_version: config.config_version,
      template_key: template.key,
      revision: 1,
      started_at: now.toISOString(),
      finished_at: now.toISOString(),
      start: null,
      finish: null,
      answers,
      photos,
    },
  };
}

/** Replaces every secret value in a line with `***`. */
export function mask(text, secrets) {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join("***");
  return out;
}

export function formatTable(rows) {
  const w = Math.max(...rows.map((r) => r.name.length), 5);
  return rows
    .map((r) => `${r.status.padEnd(4)}  ${r.name.padEnd(w)}${r.detail ? `  ${r.detail}` : ""}`)
    .join("\n");
}

/** Exit code: 0 only if nothing that ran failed and the API step ran. */
export const exitCode = (rows) => (rows.some((r) => r.status === "FAIL") ? 1 : 0);

// ---------------------------------------------------------------- HTTP

async function http(fetchFn, method, url, { headers, json, body } = {}) {
  try {
    const res = await fetchFn(url, {
      method,
      headers: {
        ...(json === undefined ? {} : { "content-type": "application/json" }),
        ...headers,
      },
      body: json === undefined ? body : JSON.stringify(json),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = undefined;
    }
    return { status: res.status, text, json: parsed, code: parsed?.code ?? s3ErrorCode(text) };
  } catch (err) {
    // Only the kind of failure: the message of a network error may contain the URL.
    return { status: 0, text: "", code: err?.cause?.code ?? err?.name ?? "error" };
  }
}

// ---------------------------------------------------------------- the steps

class Report {
  rows = [];
  add(name, status, detail = "") {
    this.rows.push({ name, status, detail });
    return status === "PASS";
  }
  check(name, ok, detail) {
    return this.add(name, ok ? "PASS" : "FAIL", detail);
  }
}

/** Logs in, takes an outlet and the config, sends a visit. Throws with a short reason. */
async function prepareVisit(ctx) {
  const { fetchFn, api, settings, now } = ctx;
  const login = await http(fetchFn, "POST", `${api}/auth/login`, {
    json: {
      email: settings.login,
      password: settings.password,
      device: {
        device_id: "acceptance-s1-b1",
        model: "s1-b1 script",
        os_version: "node",
        app_version: "0",
      },
    },
  });
  if (login.status !== 200 || !login.json?.access_token || !login.json?.project?.id) {
    throw new Error(`вход demo2: HTTP ${login.status}${login.code ? ` ${login.code}` : ""}`);
  }
  ctx.secrets.push(login.json.access_token, login.json.refresh_token);
  const auth = { authorization: `Bearer ${login.json.access_token}` };
  const projectUrl = `${api}/projects/${login.json.project.id}`;

  const pull = await http(fetchFn, "POST", `${projectUrl}/sync/pull`, {
    headers: auth,
    json: { streams: { outlets: { cursor: null } } },
  });
  const outlet = pull.json?.streams?.outlets?.records?.find((o) => o.active);
  const version = pull.json?.config_version;
  if (pull.status !== 200 || !outlet || !version) {
    throw new Error(
      `pull: HTTP ${pull.status}, нужны назначенная активная точка demo2 и опубликованная конфигурация`,
    );
  }
  const config = await http(fetchFn, "GET", `${projectUrl}/config/${version}`, { headers: auth });
  if (config.status !== 200 || !config.json) throw new Error(`конфиг: HTTP ${config.status}`);

  const visit = buildVisit({
    outletId: outlet.id,
    config: { ...config.json, config_version: version },
    now,
  });
  const visitId = randomUUID();
  const put = await http(fetchFn, "PUT", `${projectUrl}/visits/${visitId}`, {
    headers: { ...auth, "x-device-time": now.toISOString() },
    json: visit.body,
  });
  if (!isOk(put.status)) {
    throw new Error(`визит: HTTP ${put.status}${put.code ? ` ${put.code}` : ""}`);
  }
  return { auth, projectUrl, photoIds: visit.photoIds };
}

/** Step 1: size of a photo (ADR-0020). Pushes rows to `report`; remembers uploaded keys. */
async function sizeStep(ctx, report) {
  const { fetchFn, settings } = ctx;
  let visit;
  try {
    visit = await prepareVisit(ctx);
  } catch (err) {
    report.add("Визит demo2 принят API", "FAIL", err.message);
    return;
  }
  report.add("Визит demo2 принят API", "PASS", `фото в визите: ${visit.photoIds.length}`);
  const photoUrl = (id, tail) => `${visit.projectUrl}/photos/${id}/${tail}`;
  const photoId = visit.photoIds[0];

  const big = await http(fetchFn, "POST", photoUrl(photoId, "upload-url"), {
    headers: visit.auth,
    json: { size_bytes: PHOTO_MAX_BYTES + 1, sha256: "0".repeat(64) },
  });
  report.check(
    "upload-url больше 2 МБ: 422 too_large, ссылки нет",
    big.status === 422 && big.code === "too_large" && big.json?.url === undefined,
    `HTTP ${big.status}${big.code ? ` ${big.code}` : ""}`,
  );

  const file = makeJpeg();
  const declared = { size_bytes: file.length, sha256: sha256Hex(file) };
  const link = await http(fetchFn, "POST", photoUrl(photoId, "upload-url"), {
    headers: visit.auth,
    json: declared,
  });
  const url = link.json?.url;
  const headers = link.json?.headers ?? {};
  const signedLength = headers["content-length"];
  const linkOk =
    link.status === 200 &&
    link.json?.uploaded === false &&
    typeof url === "string" &&
    signedLength === String(file.length);
  report.check(
    "upload-url с телом: ссылка подписывает content-length",
    linkOk,
    `HTTP ${link.status}${linkOk ? `, content-length ${signedLength}` : ""}`,
  );
  if (!linkOk) return;
  ctx.secrets.push(url);
  // The length is computed by fetch from the body; the rest of the headers are as the API said.
  const { "content-length": _signed, ...putHeaders } = headers;
  ctx.uploadedKeys.push(keyFromUploadUrl(url, settings.b2?.bucket));

  const wrong = [];
  for (const len of [file.length + 1, file.length - 1]) {
    const res = await http(fetchFn, "PUT", url, {
      headers: putHeaders,
      body: makeJpeg({ padding: 64 + len - file.length }),
    });
    wrong.push(res);
  }
  report.check(
    "Файл другой длины по ссылке отклонён (длиннее и короче)",
    wrong.every((r) => r.status >= 400),
    wrong.map((r) => `HTTP ${r.status}${r.code ? ` ${r.code}` : ""}`).join("; "),
  );
  const absent = await http(fetchFn, "POST", photoUrl(photoId, "complete"), {
    headers: visit.auth,
    json: declared,
  });
  report.check(
    "Объекта в бакете нет (complete: 409 not_uploaded)",
    absent.status === 409 && absent.code === "not_uploaded",
    `HTTP ${absent.status}${absent.code ? ` ${absent.code}` : ""}`,
  );

  const good = await http(fetchFn, "PUT", url, { headers: putHeaders, body: file });
  report.check(
    "Файл объявленной длины с заголовками из headers загружен",
    isOk(good.status),
    `HTTP ${good.status}${good.code ? ` ${good.code}` : ""}`,
  );
  const done = await http(fetchFn, "POST", photoUrl(photoId, "complete"), {
    headers: visit.auth,
    json: declared,
  });
  report.check(
    "complete: 200",
    done.status === 200,
    `HTTP ${done.status}${done.code ? ` ${done.code}` : ""}`,
  );
}

const b2Request = (b2, method, key, { headers = {}, date }) =>
  presign({
    method,
    host: b2.host,
    path: `/${b2.bucket}/${key}`,
    headers,
    accessKeyId: b2.accessKeyId,
    secretAccessKey: b2.secretAccessKey,
    region: b2.region,
    date,
  }).url;

/** Step 2: does B2 check `x-amz-checksum-sha256`? Returns the verdict. */
async function checksumStep(ctx, report) {
  const { fetchFn, settings, now } = ctx;
  const b2 = settings.b2;
  const rightFile = makeJpeg({ padding: 64, fill: 0x41 });
  const otherFile = makeJpeg({ padding: 64, fill: 0x42 }); // same length, other content
  const signedHeaders = {
    "content-length": String(rightFile.length),
    "content-type": "image/jpeg",
    "x-amz-checksum-sha256": sha256Base64(rightFile),
  };
  const sendHeaders = { ...signedHeaders };
  delete sendHeaders["content-length"]; // computed by fetch from the body: same value
  const prefix = `s1-b1-acceptance/${randomUUID()}`;
  const put = async (name, body) => {
    const key = `${prefix}/${name}.jpg`;
    ctx.checkKeys.push(key);
    const url = b2Request(b2, "PUT", key, { headers: signedHeaders, date: now });
    ctx.secrets.push(url);
    return http(fetchFn, "PUT", url, { headers: sendHeaders, body });
  };
  const control = await put("right", rightFile);
  const mismatch = await put("other", otherFile);
  const verdict = checksumVerdict(control, mismatch);
  report.add(
    "B2: PUT с x-amz-checksum-sha256 и верным файлом принят (контроль подписи)",
    isOk(control.status) ? "PASS" : "FAIL",
    `HTTP ${control.status}${control.code ? ` ${control.code}` : ""}`,
  );
  report.add(
    "B2: вердикт по x-amz-checksum-sha256",
    verdict.kind === "inconclusive" ? "FAIL" : "PASS",
    verdict.text,
  );
  return verdict;
}

/** Deletes test objects with a presigned DELETE; says which stayed. */
async function cleanup(ctx, out) {
  const { fetchFn, settings, now } = ctx;
  const keys = [...ctx.checkKeys, ...ctx.uploadedKeys];
  if (keys.length === 0) return;
  if (!settings.b2) {
    out("Тестовые объекты остались в бакете (B2 не сконфигурирован, удалить нечем):");
    for (const k of ctx.uploadedKeys) out(`  ${k}`);
    return;
  }
  const left = [];
  for (const key of keys) {
    const url = b2Request(settings.b2, "DELETE", key, { date: now });
    ctx.secrets.push(url);
    const res = await http(fetchFn, "DELETE", url);
    if (!(isOk(res.status) || res.status === 404)) left.push(`${key} (HTTP ${res.status})`);
  }
  if (left.length === 0) {
    out(
      `Тестовые объекты удалены: ${keys.length}. Скрытые версии убирает правило бакета «Keep only the last version».`,
    );
  } else {
    out("Не удалось удалить (нужно право deleteFiles у ключа):");
    for (const l of left) out(`  ${l}`);
  }
  out("Визит demo2 остаётся в базе staging: он виден в админке.");
}

// ---------------------------------------------------------------- entry

/** Runs the acceptance; returns the exit code. `fetchFn`, `out`, `now` are injectable for tests. */
export async function main(env, { fetchFn = fetch, out = console.log, now = new Date() } = {}) {
  const settings = parseEnv(env);
  const secrets = [settings.password, env.B2_APP_KEY, env.B2_KEY_ID];
  const emit = (line) => out(mask(line, secrets));
  if (settings.missingDemo.length > 0) {
    emit(`Не заданы переменные: ${settings.missingDemo.join(", ")}`);
    return 2;
  }
  const ctx = {
    fetchFn,
    settings,
    now,
    secrets,
    api: `${settings.apiUrl}/api/mobile/v1`,
    checkKeys: [],
    uploadedKeys: [],
  };
  const report = new Report();
  emit(`S1-B1: API ${settings.apiUrl}`);

  try {
    await sizeStep(ctx, report);
  } catch (err) {
    report.add("Шаг 1 (размер)", "FAIL", `неожиданная ошибка: ${err?.message ?? err}`);
  }

  let verdict;
  if (settings.b2) {
    try {
      verdict = await checksumStep(ctx, report);
    } catch (err) {
      report.add("Шаг 2 (контрольная сумма)", "FAIL", `неожиданная ошибка: ${err?.message ?? err}`);
    }
  } else {
    report.add("Шаг 2 (контрольная сумма)", "SKIP", `не заданы: ${settings.missingB2.join(", ")}`);
  }

  emit("");
  emit(formatTable(report.rows));
  emit("");
  if (verdict) emit(`Вердикт: ${verdict.text}`);
  if (!settings.b2)
    emit("Шаг 2 пропущен: без ключа B2 нельзя подписать ссылку. Задайте B2_* и запустите снова.");
  await cleanup(ctx, emit);
  const code = exitCode(report.rows);
  emit(`Итог: ${code === 0 ? "PASS" : "FAIL"}`);
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.env);
}
