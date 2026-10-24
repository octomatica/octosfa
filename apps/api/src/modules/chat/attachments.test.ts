// Attachments of the messenger (task M.5, ADR-0100 п. 6, ADR-0106) against Postgres and MinIO in
// containers: the phone uploads by a presigned link and confirms, the admin app through the API;
// a message takes the sender's uploads of its chat; history carries short download links; the
// thumbnail is asked of the worker through `rpt_outbox`. C-1 (a photo in the team chat), C-3 (a PDF
// in «Announcements»), limits and isolation.
import { randomUUID } from "node:crypto";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { martEvents, query, type TestDatabase } from "../../../test/db.ts";
import { type Minio, startMinio } from "../../../test/minio.ts";
import { B, mobileToken, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";
import { createS3PhotoStorage, PHOTO_MAX_BYTES } from "../visits/index.ts";
import { CHAT_PHOTO_MAX_BYTES } from "./attachments.ts";

const MOBILE = SURFACES.mobile.prefix;
const ADMIN = SURFACES.admin.prefix;
const P = IDS.project;
const W = USERS.fieldWorker.id;
const S = USERS.supervisor.id;

/** W3 — in the team of S with W; W2 — in the team of S2. */
const PEOPLE = {
  w3: { id: "0c000000-0000-4000-8000-0000000000c3", email: "w3@example.test" },
  s2: { id: "0c000000-0000-4000-8000-0000000000c4", email: "s2@example.test" },
  w2: { id: "0c000000-0000-4000-8000-0000000000c5", email: "w2@example.test" },
};

async function seed(db: TestDatabase) {
  await seedVisits(db);
  for (const [key, u] of Object.entries(PEOPLE)) {
    await query(
      db.ownerUrl,
      `INSERT INTO "user" (id, email, name, password_hash)
       SELECT $1, $2, $3, password_hash FROM "user" WHERE id = $4`,
      [u.id, u.email, key, W],
    );
  }
  const members: [string, string, string | null][] = [
    [PEOPLE.s2.id, "supervisor", null],
    [PEOPLE.w2.id, "field_worker", PEOPLE.s2.id],
    [PEOPLE.w3.id, "field_worker", S],
  ];
  for (const [user, role, supervisor] of members) {
    await query(
      db.ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role, supervisor_id)
       VALUES ($1, $2, $3, $4, $5)`,
      [IDS.tenant, P, user, role, supervisor],
    );
  }
  await query(db.ownerUrl, "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2", [
    S,
    W,
  ]);
  await query(db.ownerUrl, "UPDATE project SET messenger_enabled = true WHERE id = $1", [
    B.project,
  ]);
}

let minio: Minio;
let h: Harness;
const t = { w: "", w2: "", w3: "", workerB: "", pa: "", observer: "" };
const chat = { team: "", announcements: "", teamB: "" };

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

const surface = (token: string) => ([t.w, t.w2, t.w3, t.workerB].includes(token) ? MOBILE : ADMIN);

function call(
  token: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  payload?: object,
  project = P,
) {
  return h.app.inject({
    method,
    url: `${surface(token)}/projects/${project}${path}`,
    headers: { authorization: `Bearer ${token}` },
    ...(payload === undefined ? {} : { payload }),
  });
}

async function chatsOf(token: string, project = P) {
  const res = await call(token, "GET", "/chats", undefined, project);
  expect(res.statusCode).toBe(200);
  return res.json().chats as {
    id: string;
    kind: string;
    last_message: {
      attachments: { url: string | null; file_name: string; deleted: boolean }[];
    } | null;
  }[];
}

beforeAll(async () => {
  minio = await startMinio();
  // Storage checks signatures against real time: the API clock starts now.
  h = await harness(undefined, {
    seed,
    storage: createS3PhotoStorage(minio.config),
    start: new Date(),
  });
  t.w = await mobileToken(h, USERS.fieldWorker.email);
  t.w2 = await mobileToken(h, PEOPLE.w2.email);
  t.w3 = await mobileToken(h, PEOPLE.w3.email);
  t.workerB = await mobileToken(h, B.worker.email);
  t.pa = await adminToken(USERS.projectAdmin.email);
  t.observer = await adminToken(USERS.observer.email);
  const on = await h.app.inject({
    method: "PATCH",
    url: `${ADMIN}/projects/${P}/settings`,
    headers: { authorization: `Bearer ${t.pa}` },
    payload: { messenger_enabled: true },
  });
  expect(on.statusCode).toBe(200);
  const mine = await chatsOf(t.w);
  chat.team = mine.find((c) => c.kind === "team")?.id ?? "";
  chat.announcements = mine.find((c) => c.kind === "announcements")?.id ?? "";
  // Project B: a chat made by the owner, invisible from project A.
  chat.teamB = randomUUID();
  await query(
    h.db.ownerUrl,
    `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by)
     VALUES ($1, $2, $3, 'group', 'B', $4)`,
    [chat.teamB, B.tenant, B.project, B.worker.id],
  );
  await query(
    h.db.ownerUrl,
    `INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id) VALUES ($1, $2, $3, $4)`,
    [B.tenant, B.project, chat.teamB, B.worker.id],
  );
});

afterAll(async () => {
  await h?.close();
  await minio?.stop();
});

/** A small JPEG-like body: storage does not look inside. */
const bytes = (n: number, fill = 7) => Buffer.alloc(n, fill);

const photo = { content_type: "image/jpeg", size_bytes: 1200, file_name: "shelf.jpg" };

const uploadUrl = (token: string, chatId: string, id: string, body: object = photo) =>
  call(token, "POST", `/chats/${chatId}/attachments/${id}/upload-url`, body);

const complete = (token: string, chatId: string, id: string) =>
  call(token, "POST", `/chats/${chatId}/attachments/${id}/complete`);

/** upload-url, PUT by the link as the phone does it, complete. */
async function uploaded(
  token: string,
  chatId: string,
  body: { content_type: string; size_bytes: number; file_name: string } = photo,
) {
  const id = randomUUID();
  const link = await uploadUrl(token, chatId, id, body);
  expect(link.statusCode).toBe(200);
  const put = await fetch(link.json().url, {
    method: "PUT",
    headers: link.json().headers,
    body: bytes(body.size_bytes),
  });
  expect(put.status).toBe(200);
  const done = await complete(token, chatId, id);
  expect(done.statusCode).toBe(200);
  return id;
}

const send = (token: string, chatId: string, body: object, id: string = randomUUID()) =>
  call(token, "PUT", `/chats/${chatId}/messages/${id}`, body);

describe("C-1: a photo in the team chat", () => {
  test("upload-url signs the type and length; PUT; complete asks the worker for a thumbnail", async () => {
    const id = randomUUID();
    const link = await uploadUrl(t.w, chat.team, id);
    expect(link.statusCode).toBe(200);
    const body = link.json();
    expect(body.uploaded).toBe(false);
    expect(body.headers).toEqual({ "content-type": "image/jpeg", "content-length": "1200" });
    expect(new URL(body.url).pathname).toContain(`/${P}/chat/${chat.team}/${id}.jpg`);
    // Storage refuses another length than the signed one.
    const short = await fetch(body.url, {
      method: "PUT",
      headers: { ...body.headers, "content-length": "10" },
      body: bytes(10),
    });
    expect(short.ok).toBe(false);
    expect((await complete(t.w, chat.team, id)).json().code).toBe("not_uploaded");
    await fetch(body.url, { method: "PUT", headers: body.headers, body: bytes(1200) });
    const done = await complete(t.w, chat.team, id);
    expect(done.statusCode).toBe(200);
    expect(done.json()).toMatchObject({
      id,
      kind: "photo",
      content_type: "image/jpeg",
      size_bytes: 1200,
      file_name: "shelf.jpg",
      deleted: false,
    });
    expect(done.json().preview_url).toBe(done.json().url);
    // Again: the same answer, one event; a new link is not needed.
    expect((await complete(t.w, chat.team, id)).statusCode).toBe(200);
    expect((await uploadUrl(t.w, chat.team, id)).json()).toEqual({ uploaded: true });
    const events = await martEvents(h.db.ownerUrl, { kind: "chat_photo_uploaded", mentions: id });
    expect(events).toEqual([
      { kind: "chat_photo_uploaded", project_id: P, payload: { attachment_id: id } },
    ]);
  });

  test("a message of photos only; members get links, the thumbnail once the worker made it", async () => {
    const first = await uploaded(t.w, chat.team);
    const second = await uploaded(t.w, chat.team);
    const messageId = randomUUID();
    const body = { text: "", attachment_ids: [second, first] };
    const sent = await send(t.w, chat.team, body, messageId);
    expect(sent.statusCode).toBe(201);
    expect(sent.json().attachments.map((a: { id: string }) => a.id)).toEqual([second, first]);
    // A repeat is the same message; another list is another message.
    expect((await send(t.w, chat.team, body, messageId)).statusCode).toBe(200);
    const other = await send(t.w, chat.team, { text: "", attachment_ids: [first] }, messageId);
    expect(other.statusCode).toBe(409);
    // The worker's mark: the preview link turns to `_400`.
    await query(h.db.ownerUrl, "UPDATE chat_attachment SET thumb_at = now() WHERE id = $1", [
      first,
    ]);
    const history = await call(t.w3, "GET", `/chats/${chat.team}/messages`);
    expect(history.statusCode).toBe(200);
    const message = history.json().messages.find((m: { id: string }) => m.id === messageId) as {
      attachments: {
        id: string;
        url: string;
        preview_url: string;
        links_expire_at: string;
      }[];
    };
    const [a2, a1] = message.attachments;
    expect(new URL(a1?.preview_url ?? "").pathname).toContain(`/${first}_400.jpg`);
    expect(a2?.preview_url).toBe(a2?.url);
    const expires = Date.parse(a1?.links_expire_at ?? "") - Date.now();
    expect(expires).toBeGreaterThan(14 * 60 * 1000);
    expect(expires).toBeLessThanOrEqual(15 * 60 * 1000);
    const download = await fetch(a2?.url ?? "");
    expect(download.status).toBe(200);
    expect(Buffer.from(await download.arrayBuffer())).toEqual(bytes(1200));
    // The list shows the attachments of the last message without links.
    const line = (await chatsOf(t.w3)).find((c) => c.id === chat.team)?.last_message;
    expect(line?.attachments.map((a) => [a.file_name, a.url])).toEqual([
      ["shelf.jpg", null],
      ["shelf.jpg", null],
    ]);
    // Sent, an attachment lives the media term, never longer than its message.
    const [terms] = await query(
      h.db.ownerUrl,
      `SELECT bool_and(a.expires_at <= m.expires_at AND a.expires_at > now() + interval '80 days') AS within,
              bool_and(a.position IS NOT NULL) AS placed
         FROM chat_attachment a JOIN chat_message m ON m.id = a.message_id WHERE m.id = $1`,
      [messageId],
    );
    expect(terms).toEqual({ within: true, placed: true });
  });

  test("a message takes only the sender's completed uploads of this chat, each once", async () => {
    const mine = await uploaded(t.w, chat.team);
    const ofColleague = await uploaded(t.w3, chat.team);
    const pending = randomUUID();
    expect((await uploadUrl(t.w, chat.team, pending)).statusCode).toBe(200);
    const sent = await uploaded(t.w, chat.team);
    expect((await send(t.w, chat.team, { text: "x", attachment_ids: [sent] })).statusCode).toBe(
      201,
    );
    for (const id of [ofColleague, pending, sent, randomUUID()]) {
      const res = await send(t.w, chat.team, { text: "x", attachment_ids: [mine, id] });
      expect(res.statusCode).toBe(422);
      expect(res.json().code).toBe("invalid_attachment");
    }
    const twice = await send(t.w, chat.team, { text: "", attachment_ids: [mine, mine] });
    expect(twice.statusCode).toBe(400);
    const eleven = Array.from({ length: 11 }, () => randomUUID());
    expect((await send(t.w, chat.team, { text: "x", attachment_ids: eleven })).statusCode).toBe(
      400,
    );
    expect((await send(t.w, chat.team, { text: " ", attachment_ids: [] })).statusCode).toBe(400);
    // Nothing of the refused sends was attached.
    expect((await send(t.w, chat.team, { text: "", attachment_ids: [mine] })).statusCode).toBe(201);
  });

  test("an upload of another chat cannot go into this one", async () => {
    const direct = await call(t.w, "POST", "/direct-chats", { user_id: PEOPLE.w3.id });
    expect([200, 201]).toContain(direct.statusCode);
    const inTeam = await uploaded(t.w, chat.team);
    const res = await send(t.w, direct.json().id, { text: "", attachment_ids: [inTeam] });
    expect(res.json().code).toBe("invalid_attachment");
  });
});

describe("upload rules (ADR-0106 п. 4)", () => {
  test("a photo of a chat has the limit of a visit photo", () => {
    expect(CHAT_PHOTO_MAX_BYTES).toBe(PHOTO_MAX_BYTES);
  });

  test("types and limits: a photo up to 2 MB, a file up to 20 MB, a named file", async () => {
    const big = { ...photo, size_bytes: PHOTO_MAX_BYTES + 1 };
    const tooLarge = await uploadUrl(t.w, chat.team, randomUUID(), big);
    expect(tooLarge.statusCode).toBe(422);
    expect(tooLarge.json().code).toBe("too_large");
    const xlsx = await uploadUrl(t.w, chat.team, randomUUID(), {
      content_type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      size_bytes: PHOTO_MAX_BYTES + 1,
      file_name: "prices.xlsx",
    });
    expect(xlsx.statusCode).toBe(200);
    for (const body of [
      { ...photo, content_type: "video/mp4" },
      { ...photo, content_type: "application/pdf", size_bytes: 20 * 1024 * 1024 + 1 },
      { ...photo, file_name: "  " },
      { ...photo, size_bytes: 0 },
    ]) {
      expect((await uploadUrl(t.w, chat.team, randomUUID(), body)).statusCode).toBe(400);
    }
  });

  test("the same id with another file or chat — conflict; a repeat — a new link", async () => {
    const id = randomUUID();
    expect((await uploadUrl(t.w, chat.team, id)).statusCode).toBe(200);
    const again = await uploadUrl(t.w, chat.team, id);
    expect(again.json().uploaded).toBe(false);
    for (const [token, chatId, body] of [
      [t.w, chat.team, { ...photo, size_bytes: 1201 }],
      [t.w, chat.team, { ...photo, file_name: "other.jpg" }],
      [t.w3, chat.team, photo],
      [t.w, chat.announcements, photo],
    ] as const) {
      const res = await uploadUrl(token, chatId, id, body);
      // Into «Announcements» a field worker may not write at all.
      expect(res.statusCode).toBe(chatId === chat.announcements ? 403 : 409);
    }
    // Someone else's upload is not theirs to complete.
    expect((await complete(t.w3, chat.team, id)).statusCode).toBe(404);
  });

  test("who may upload: a member who may write; another team, project or role — no", async () => {
    const announce = await uploadUrl(t.w, chat.announcements, randomUUID());
    expect(announce.statusCode).toBe(403);
    expect(announce.json().code).toBe("read_only");
    expect((await uploadUrl(t.w2, chat.team, randomUUID())).statusCode).toBe(404);
    const otherProject = await call(
      t.w,
      "POST",
      `/chats/${chat.teamB}/attachments/${randomUUID()}/upload-url`,
      photo,
      B.project,
    );
    expect(otherProject.statusCode).toBe(403);
    // Project B's chat from project A: not found (RLS).
    expect((await uploadUrl(t.w, chat.teamB, randomUUID())).statusCode).toBe(404);
    // An id taken in project B is a conflict in project A, never its row.
    const idOfB = randomUUID();
    const inB = await call(
      t.workerB,
      "POST",
      `/chats/${chat.teamB}/attachments/${idOfB}/upload-url`,
      photo,
      B.project,
    );
    expect(inB.statusCode).toBe(200);
    expect((await uploadUrl(t.w, chat.team, idOfB)).json().code).toBe("conflict");
    const observer = await call(t.observer, "GET", `/chats/${chat.team}/attachments/${idOfB}`);
    expect(observer.statusCode).toBe(403);
  });
});

describe("C-3: a PDF in «Announcements» from the admin app", () => {
  const pdf = (content: Buffer) => ({
    content_type: "application/pdf",
    file_name: "График «октябрь».pdf",
    content_base64: content.toString("base64"),
  });

  test("the API stores it; the field worker reads the message and downloads the file by name", async () => {
    const id = randomUUID();
    const file = bytes(3000, 9);
    const path = `/chats/${chat.announcements}/attachments/${id}`;
    const stored = await call(t.pa, "PUT", path, pdf(file));
    expect(stored.statusCode).toBe(201);
    expect(stored.json()).toMatchObject({ kind: "file", size_bytes: 3000, preview_url: null });
    expect((await call(t.pa, "PUT", path, pdf(file))).statusCode).toBe(200);
    expect((await call(t.pa, "PUT", path, pdf(bytes(10)))).json().code).toBe("conflict");
    // No thumbnail for a file.
    expect(await martEvents(h.db.ownerUrl, { mentions: id })).toEqual([]);
    const messageId = randomUUID();
    const sent = await send(
      t.pa,
      chat.announcements,
      { text: "Schedule", attachment_ids: [id] },
      messageId,
    );
    expect(sent.statusCode).toBe(201);
    const history = await call(t.w2, "GET", `/chats/${chat.announcements}/messages`);
    const [attachment] = history
      .json()
      .messages.find((m: { id: string }) => m.id === messageId).attachments;
    const download = await fetch(attachment.url);
    expect(download.status).toBe(200);
    expect(download.headers.get("content-disposition")).toContain(
      `filename*=UTF-8''${encodeURIComponent("График «октябрь».pdf")}`,
    );
    expect(Buffer.from(await download.arrayBuffer())).toEqual(file);
    // Fresh links of one attachment.
    const fresh = await call(t.w, "GET", `/chats/${chat.announcements}/attachments/${id}`);
    expect(fresh.statusCode).toBe(200);
    expect(fresh.json().url).toEqual(expect.any(String));
  });

  test("a photo from the admin app gets a thumbnail too; the phone routes are not in the admin app", async () => {
    const id = randomUUID();
    const res = await call(t.pa, "PUT", `/chats/${chat.announcements}/attachments/${id}`, {
      content_type: "image/jpeg",
      file_name: "stand.jpg",
      content_base64: bytes(500).toString("base64"),
    });
    expect(res.statusCode).toBe(201);
    expect(
      await martEvents(h.db.ownerUrl, { kind: "chat_photo_uploaded", mentions: id }),
    ).toHaveLength(1);
    const tooBig = await call(
      t.pa,
      "PUT",
      `/chats/${chat.announcements}/attachments/${randomUUID()}`,
      {
        content_type: "image/jpeg",
        file_name: "big.jpg",
        content_base64: bytes(PHOTO_MAX_BYTES + 1).toString("base64"),
      },
    );
    expect(tooBig.json().code).toBe("too_large");
    const phoneRoute = await call(
      t.pa,
      "POST",
      `/chats/${chat.announcements}/attachments/${id}/upload-url`,
      photo,
    );
    expect(phoneRoute.statusCode).toBe(404);
  });
});

describe("deletion", () => {
  test("a deleted message loses its attachments at once; one gone by retention has no links", async () => {
    const kept = await uploaded(t.w, chat.team);
    const gone = await uploaded(t.w, chat.team);
    const keepId = randomUUID();
    await send(t.w, chat.team, { text: "", attachment_ids: [kept, gone] }, keepId);
    await query(h.db.ownerUrl, "UPDATE chat_attachment SET deleted_at = now() WHERE id = $1", [
      gone,
    ]);
    const one = await call(t.w, "GET", `/chats/${chat.team}/attachments/${gone}`);
    expect(one.json()).toMatchObject({ deleted: true, url: null, preview_url: null });
    const own = await uploaded(t.w, chat.team);
    const deleteId = randomUUID();
    await send(t.w, chat.team, { text: "", attachment_ids: [own] }, deleteId);
    const deleted = await call(t.w, "DELETE", `/chats/${chat.team}/messages/${deleteId}`);
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().attachments).toEqual([]);
    expect((await call(t.w, "GET", `/chats/${chat.team}/attachments/${own}`)).statusCode).toBe(404);
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT expires_at <= now() AS expired FROM chat_attachment WHERE id = $1",
      [own],
    );
    expect(row?.expired).toBe(true);
    // An upload not sent has no download and lives a week.
    const unsent = await uploaded(t.w, chat.team);
    const [term] = await query(
      h.db.ownerUrl,
      "SELECT round(extract(epoch FROM expires_at - created_at) / 86400) AS days FROM chat_attachment WHERE id = $1",
      [unsent],
    );
    expect(Number(term?.days)).toBe(7);
    expect((await call(t.w, "GET", `/chats/${chat.team}/attachments/${unsent}`)).statusCode).toBe(
      404,
    );
  });
});

test("no storage configured: uploads answer 503", async () => {
  const bare = await harness(undefined, { seed });
  try {
    const token = await mobileToken(bare, USERS.fieldWorker.email);
    const res = await bare.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/chats/${randomUUID()}/attachments/${randomUUID()}/upload-url`,
      headers: { authorization: `Bearer ${token}` },
      payload: photo,
    });
    expect(res.statusCode).toBe(503);
    const done = await bare.app.inject({
      method: "POST",
      url: `${MOBILE}/projects/${P}/chats/${randomUUID()}/attachments/${randomUUID()}/complete`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(done.statusCode).toBe(503);
  } finally {
    await bare.close();
  }
});

describe("races and access (review of PR #356)", () => {
  test("two sends of one upload at once: one message gets it, the other is refused whole", async () => {
    const shared = await uploaded(t.w, chat.team);
    const [a, b] = [randomUUID(), randomUUID()];
    // The chat row held: both sends check the upload, then wait for the number of the chat.
    const holder = new pg.Client({ connectionString: h.db.ownerUrl });
    await holder.connect();
    let results: Awaited<ReturnType<typeof send>>[];
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT id FROM chat WHERE id = $1 FOR UPDATE", [chat.team]);
      const sends = Promise.all(
        [a, b].map((id) => send(t.w, chat.team, { text: "race", attachment_ids: [shared] }, id)),
      );
      const end = Date.now() + 10_000;
      for (;;) {
        const [waiting] = await query(
          h.db.ownerUrl,
          "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype IN ('transactionid', 'tuple')",
        );
        if (Number(waiting?.n) >= 2) break;
        if (Date.now() > end) throw new Error("the sends never waited for the chat");
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await holder.query("COMMIT");
      results = await sends;
    } finally {
      await holder.end();
    }
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 422]);
    const winner = results[0]?.statusCode === 201 ? a : b;
    const loser = winner === a ? b : a;
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT message_id FROM chat_attachment WHERE id = $1",
      [shared],
    );
    expect(row?.message_id).toBe(winner);
    // The refused send left no message and no number behind.
    expect(
      await query(h.db.ownerUrl, "SELECT id FROM chat_message WHERE id = $1", [loser]),
    ).toEqual([]);
  });

  test("two link requests of one upload at once: both get a link, no conflict", async () => {
    const id = randomUUID();
    const results = await Promise.all([
      uploadUrl(t.w, chat.team, id),
      uploadUrl(t.w, chat.team, id),
    ]);
    expect(results.map((r) => r.statusCode)).toEqual([200, 200]);
  });

  test("an insert that meets another unique key of the row is a conflict, not a 500", async () => {
    // Two link requests at once can both pass the id check and collide on the unique storage key
    // first; here the key is taken by a row under another id, which makes that order certain.
    const id = randomUUID();
    expect((await uploadUrl(t.w, chat.team, id)).statusCode).toBe(200);
    await query(h.db.ownerUrl, "UPDATE chat_attachment SET id = $1 WHERE id = $2", [
      randomUUID(),
      id,
    ]);
    const again = await uploadUrl(t.w, chat.team, id);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: "conflict" });
  });

  test("a sent attachment: no links for someone outside the chat or who left it", async () => {
    const id = await uploaded(t.w, chat.team);
    await send(t.w, chat.team, { text: "", attachment_ids: [id] });
    const path = `/chats/${chat.team}/attachments/${id}`;
    expect((await call(t.w3, "GET", path)).statusCode).toBe(200);
    expect((await call(t.w2, "GET", path)).statusCode).toBe(404);
    await query(
      h.db.ownerUrl,
      "UPDATE chat_member SET left_at = now() WHERE chat_id = $1 AND user_id = $2",
      [chat.team, PEOPLE.w3.id],
    );
    try {
      expect((await call(t.w3, "GET", path)).statusCode).toBe(404);
      expect((await call(t.w3, "GET", `/chats/${chat.team}/messages`)).statusCode).toBe(404);
    } finally {
      await query(
        h.db.ownerUrl,
        "UPDATE chat_member SET left_at = NULL WHERE chat_id = $1 AND user_id = $2",
        [chat.team, PEOPLE.w3.id],
      );
    }
  });

  test("complete: a stored object of another size — size_mismatch, upload again", async () => {
    const id = randomUUID();
    await uploadUrl(t.w, chat.team, id);
    await minio.client.send(
      new PutObjectCommand({
        Bucket: minio.config.bucket,
        Key: `${P}/chat/${chat.team}/${id}.jpg`,
        Body: bytes(100),
      }),
    );
    const res = await complete(t.w, chat.team, id);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("size_mismatch");
  });

  test("an attachment past its term reads deleted in the list too", async () => {
    const id = await uploaded(t.w, chat.team);
    await send(t.w, chat.team, { text: "", attachment_ids: [id] });
    await query(
      h.db.ownerUrl,
      "UPDATE chat_attachment SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day' WHERE id = $1",
      [id],
    );
    const line = (await chatsOf(t.w)).find((c) => c.id === chat.team)?.last_message;
    expect(line?.attachments.map((a) => a.deleted)).toEqual([true]);
  });
});
