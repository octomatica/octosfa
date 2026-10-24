// Settings «Messenger» of a project (task M.6, ADR-0100 п. 7, 8, ADR-0104) against a migrated
// Postgres: who may see and change them, files never longer than messages, a longer term moves every
// message and file from its own time, a shorter one deletes nothing before 14 days, deleted ones stay
// deleted, files not sent keep their term, another project is not touched; the switch.
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../../../test/auth-fixture.ts";
import { query, type TestDatabase } from "../../../test/db.ts";
import { B, seedVisits } from "../../../test/visits-fixture.ts";
import { SURFACES } from "../../app.ts";

const API = SURFACES.admin.prefix;
const P = IDS.project;
const PA = USERS.projectAdmin.id;

const CHAT = "1c000000-0000-4000-8000-0000000000e1";
const CHAT_B = "1c000000-0000-4000-8000-0000000000e2";
/** Messages of project A (12 and 3 months by default): old, recent, deleted by the author. */
const MSG = {
  old: "1d000000-0000-4000-8000-0000000000e1",
  recent: "1d000000-0000-4000-8000-0000000000e2",
  deleted: "1d000000-0000-4000-8000-0000000000e3",
  b: "1d000000-0000-4000-8000-0000000000e4",
};
/** Files: of the old and the recent message, of the deleted one, one not sent yet; of project B. */
const FILE = {
  old: "1e000000-0000-4000-8000-0000000000e1",
  recent: "1e000000-0000-4000-8000-0000000000e2",
  deleted: "1e000000-0000-4000-8000-0000000000e3",
  unsent: "1e000000-0000-4000-8000-0000000000e4",
  b: "1e000000-0000-4000-8000-0000000000e5",
};

// The API clock: 2026-10-15T08:00:00Z, so «14 days from now» is 2026-10-29T08:00:00Z.
const EARLIEST = "2026-10-29T08:00:00.000Z";

const INITIAL = {
  [MSG.old]: "2027-01-01T10:00:00.000Z",
  [MSG.recent]: "2027-10-10T10:00:00.000Z",
  [MSG.deleted]: "2027-02-01T10:00:00.000Z",
  [MSG.b]: "2027-01-01T10:00:00.000Z",
  [FILE.old]: "2026-04-01T10:00:00.000Z",
  [FILE.recent]: "2027-01-10T10:00:00.000Z",
  [FILE.deleted]: "2026-10-15T07:00:00.000Z",
  [FILE.unsent]: "2026-10-16T10:00:00.000Z",
  [FILE.b]: "2026-04-01T10:00:00.000Z",
};

async function seed(db: TestDatabase): Promise<void> {
  await seedVisits(db);
  await query(db.ownerUrl, "UPDATE project SET messenger_enabled = true WHERE id = ANY($1)", [
    [P, B.project],
  ]);
  const chat = (id: string, tenant: string, project: string, author: string) =>
    query(
      db.ownerUrl,
      `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by, last_seq, created_at)
       VALUES ($1, $2, $3, 'group', 'Team', $4, 3, '2025-12-01T10:00:00Z')`,
      [id, tenant, project, author],
    );
  await chat(CHAT, IDS.tenant, P, PA);
  await chat(CHAT_B, B.tenant, B.project, B.worker.id);
  const message = (
    id: string,
    seq: number,
    created: string,
    deleted: boolean,
    where: [string, string, string, string] = [IDS.tenant, P, CHAT, PA],
  ) =>
    query(
      db.ownerUrl,
      `INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text,
                                 created_at, deleted_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        id,
        ...where.slice(0, 3),
        seq,
        where[3],
        deleted ? "" : "Hi",
        created,
        deleted ? "2026-10-15T07:00:00Z" : null,
        INITIAL[id],
      ],
    );
  await message(MSG.old, 1, "2026-01-01T10:00:00Z", false);
  await message(MSG.recent, 2, "2026-10-10T10:00:00Z", false);
  await message(MSG.deleted, 3, "2026-02-01T10:00:00Z", true);
  await message(MSG.b, 1, "2026-01-01T10:00:00Z", false, [
    B.tenant,
    B.project,
    CHAT_B,
    B.worker.id,
  ]);
  const file = (
    id: string,
    messageId: string | null,
    uploaded: string,
    where: [string, string, string] = [IDS.tenant, P, CHAT],
  ) =>
    query(
      db.ownerUrl,
      `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position, kind,
                                    storage_key, content_type, size_bytes, file_name, created_at,
                                    uploaded_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'photo', $7, 'image/jpeg', 10, 'a.jpg', $8, $8, $9)`,
      [
        id,
        ...where,
        messageId,
        messageId === null ? null : 0,
        `${where[1]}/chat/${id}.jpg`,
        uploaded,
        INITIAL[id],
      ],
    );
  await file(FILE.old, MSG.old, "2026-01-01T09:59:00Z");
  await file(FILE.recent, MSG.recent, "2026-10-10T09:59:00Z");
  await file(FILE.deleted, MSG.deleted, "2026-02-01T09:59:00Z");
  await file(FILE.unsent, null, "2026-10-15T07:30:00Z");
  await file(FILE.b, MSG.b, "2026-01-01T09:59:00Z", [B.tenant, B.project, CHAT_B]);
}

let h: Harness;
const tokens: Record<string, string> = {};

beforeAll(async () => {
  h = await harness(undefined, { seed });
  for (const [key, user] of Object.entries(USERS)) {
    if (!["projectAdmin", "platformAdmin", "observer", "supervisor"].includes(key)) continue;
    const res = await h.app.inject({
      method: "POST",
      url: `${API}/auth/login`,
      payload: { email: user.email, password: PASSWORD },
    });
    expect(res.statusCode).toBe(200);
    tokens[key] = res.json().access_token;
  }
});

afterAll(async () => {
  await h?.close();
});

const call = (
  method: "GET" | "PUT",
  path: string,
  as = "projectAdmin",
  payload?: object,
  project = P,
) =>
  h.app.inject({
    method,
    url: `${API}/projects/${project}${path}`,
    headers: { authorization: `Bearer ${tokens[as]}` },
    ...(payload ? { payload } : {}),
  });

const terms = async () =>
  Object.fromEntries(
    (
      await query<{ id: string; expires_at: Date }>(
        h.db.ownerUrl,
        `SELECT id, expires_at FROM chat_message UNION ALL SELECT id, expires_at FROM chat_attachment`,
      )
    ).map((r) => [r.id, r.expires_at.toISOString()]),
  );

const reset = () =>
  query(
    h.db.ownerUrl,
    `UPDATE project SET chat_retention_months = 12, chat_media_retention_months = 3,
                        messenger_enabled = true WHERE id = $1`,
    [P],
  ).then(async () => {
    for (const [id, at] of Object.entries(INITIAL)) {
      await query(h.db.ownerUrl, "UPDATE chat_message SET expires_at = $2 WHERE id = $1", [id, at]);
      await query(h.db.ownerUrl, "UPDATE chat_attachment SET expires_at = $2 WHERE id = $1", [
        id,
        at,
      ]);
    }
  });

describe("who sees the settings «Messenger»", () => {
  test("the Project admin and Platform admin; the observer and the supervisor do not", async () => {
    for (const as of ["projectAdmin", "platformAdmin"]) {
      const res = await call("GET", "/messenger-settings", as);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        enabled: true,
        retention_months: 12,
        media_retention_months: 3,
        team_chats_enabled: true,
        announcements_enabled: true,
      });
    }
    for (const as of ["observer", "supervisor"]) {
      expect((await call("GET", "/messenger-settings", as)).statusCode).toBe(403);
      expect(
        (await call("PUT", "/messenger-settings", as, { retention_months: 24 })).statusCode,
      ).toBe(403);
      const preview = "/messenger-settings/preview?retention_months=1&media_retention_months=1";
      expect((await call("GET", preview, as)).statusCode).toBe(403);
    }
    // Another client's project is not found.
    const other = await call("GET", "/messenger-settings", "projectAdmin", undefined, B.project);
    expect(other.statusCode).toBe(404);
    expect(
      (await call("PUT", "/messenger-settings", "projectAdmin", { enabled: false }, B.project))
        .statusCode,
    ).toBe(404);
    expect(await terms()).toEqual(INITIAL);
  });
});

describe("the terms", () => {
  test("files are never kept longer than messages; out of 1–120 — 400", async () => {
    for (const body of [
      { media_retention_months: 13 },
      { retention_months: 2 },
      { retention_months: 0 },
      { retention_months: 121 },
      { media_retention_months: 1.5 },
    ]) {
      const res = await call("PUT", "/messenger-settings", "projectAdmin", body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
    const res = await call(
      "GET",
      "/messenger-settings/preview?retention_months=2&media_retention_months=3",
    );
    expect(res.statusCode).toBe(400);
    expect((await call("GET", "/messenger-settings")).json()).toMatchObject({
      retention_months: 12,
      media_retention_months: 3,
    });
    expect(await terms()).toEqual(INITIAL);
  });

  test("a longer term moves every message and file from its own time; deleted and other projects stay", async () => {
    await reset();
    const res = await call("PUT", "/messenger-settings", "projectAdmin", {
      retention_months: 24,
      media_retention_months: 6,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      enabled: true,
      retention_months: 24,
      media_retention_months: 6,
      team_chats_enabled: true,
      announcements_enabled: true,
    });
    expect(await terms()).toEqual({
      ...INITIAL,
      [MSG.old]: "2028-01-01T10:00:00.000Z",
      [MSG.recent]: "2028-10-10T10:00:00.000Z",
      [FILE.old]: "2026-07-01T09:59:00.000Z",
      [FILE.recent]: "2027-04-10T09:59:00.000Z",
    });
  });

  test("a shorter term deletes nothing before 14 days and does not delay what is due sooner", async () => {
    await reset();
    // The file of the old message is due already; the recent message has a whole month.
    const preview = await call(
      "GET",
      "/messenger-settings/preview?retention_months=1&media_retention_months=1",
    );
    expect(preview.statusCode).toBe(200);
    expect(preview.json()).toEqual({
      retention_months: 1,
      media_retention_months: 1,
      shorter: true,
      messages: { date: "2026-10-29", count: 1 },
      files: null,
    });
    expect(await terms()).toEqual(INITIAL);

    const res = await call("PUT", "/messenger-settings", "projectAdmin", {
      retention_months: 1,
      media_retention_months: 1,
    });
    expect(res.statusCode).toBe(200);
    expect(await terms()).toEqual({
      ...INITIAL,
      [MSG.old]: EARLIEST,
      [MSG.recent]: "2026-11-10T10:00:00.000Z",
      [FILE.recent]: "2026-11-10T09:59:00.000Z",
    });

    // Back to longer: the dates follow the new term again, the floor is gone.
    expect(
      (await call("PUT", "/messenger-settings", "projectAdmin", { retention_months: 12 }))
        .statusCode,
    ).toBe(200);
    const after = await terms();
    expect(after[MSG.old]).toBe("2027-01-01T10:00:00.000Z");
    expect(after[FILE.recent]).toBe("2026-11-10T09:59:00.000Z");
  });

  test("a preview counts files of live messages only", async () => {
    await reset();
    // Files 3 → 1 month: uploaded on 2026-09-01, the recent file and the files of the deleted
    // message and of no message would all be due; only the first one counts.
    await query(
      h.db.ownerUrl,
      "UPDATE chat_attachment SET uploaded_at = '2026-09-01T10:00:00Z' WHERE id = ANY($1)",
      [[FILE.recent, FILE.deleted, FILE.unsent]],
    );
    await query(
      h.db.ownerUrl,
      "UPDATE chat_attachment SET expires_at = '2027-01-01T10:00:00Z' WHERE id = ANY($1)",
      [[FILE.deleted, FILE.unsent]],
    );
    const res = await call(
      "GET",
      "/messenger-settings/preview?retention_months=12&media_retention_months=1",
    );
    expect(res.json()).toMatchObject({ shorter: true, files: { date: "2026-10-29", count: 1 } });
    await query(
      h.db.ownerUrl,
      `UPDATE chat_attachment SET uploaded_at = created_at WHERE id = ANY($1)`,
      [[FILE.recent, FILE.deleted, FILE.unsent]],
    );
  });

  test("a preview of the same or longer terms is not shorter and deletes nothing", async () => {
    await reset();
    const res = await call(
      "GET",
      "/messenger-settings/preview?retention_months=12&media_retention_months=3",
    );
    expect(res.json()).toEqual({
      retention_months: 12,
      media_retention_months: 3,
      shorter: false,
      messages: null,
      files: null,
    });
  });
});

describe("the switch (ADR-0100 п. 8)", () => {
  test("off closes the chats, on again brings «Announcements» and keeps the messages", async () => {
    await reset();
    const off = await call("PUT", "/messenger-settings", "platformAdmin", { enabled: false });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toEqual({
      enabled: false,
      retention_months: 12,
      media_retention_months: 3,
      team_chats_enabled: true,
      announcements_enabled: true,
    });
    expect((await call("GET", "/chats")).statusCode).toBe(403);

    const on = await call("PUT", "/messenger-settings", "projectAdmin", { enabled: true });
    expect(on.json().enabled).toBe(true);
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT count(*)::int AS n FROM chat WHERE project_id = $1 AND kind = 'announcements'",
      [P],
    );
    expect(row?.n).toBe(1);
    expect((await call("GET", "/chats")).statusCode).toBe(200);
    expect(await terms()).toEqual(INITIAL);
  });
});

describe("the flags of team chats and «Announcements» (ADR-0111)", () => {
  test("a field left out keeps its value; the flags move no term", async () => {
    await reset();
    const off = await call("PUT", "/messenger-settings", "projectAdmin", {
      announcements_enabled: false,
    });
    expect(off.statusCode).toBe(200);
    expect(off.json()).toMatchObject({ team_chats_enabled: true, announcements_enabled: false });
    const both = await call("PUT", "/messenger-settings", "platformAdmin", {
      team_chats_enabled: false,
    });
    expect(both.json()).toMatchObject({
      enabled: true,
      team_chats_enabled: false,
      announcements_enabled: false,
    });
    expect((await call("GET", "/messenger-settings")).json()).toMatchObject({
      team_chats_enabled: false,
      announcements_enabled: false,
    });
    expect(await terms()).toEqual(INITIAL);
    const on = await call("PUT", "/messenger-settings", "projectAdmin", {
      team_chats_enabled: true,
      announcements_enabled: true,
    });
    expect(on.json()).toMatchObject({ team_chats_enabled: true, announcements_enabled: true });
    expect(
      (await call("PUT", "/messenger-settings", "projectAdmin", { team_chats_enabled: "no" }))
        .statusCode,
    ).toBe(400);
  });
});

test("a message sent after a change gets the new term", async () => {
  expect(
    (
      await call("PUT", "/messenger-settings", "projectAdmin", {
        retention_months: 2,
        media_retention_months: 2,
      })
    ).statusCode,
  ).toBe(200);
  const [chat] = await query<{ id: string }>(
    h.db.ownerUrl,
    "SELECT id FROM chat WHERE project_id = $1 AND kind = 'announcements'",
    [P],
  );
  const id = "1d000000-0000-4000-8000-0000000000e9";
  const res = await call("PUT", `/chats/${chat?.id}/messages/${id}`, "projectAdmin", {
    text: "Two months",
  });
  expect(res.statusCode).toBe(201);
  // `created_at` and `expires_at` come from the database clock.
  const [row] = await query<{ ok: boolean }>(
    h.db.ownerUrl,
    `SELECT expires_at = created_at + interval '2 months' AS ok FROM chat_message WHERE id = $1`,
    [id],
  );
  expect(row?.ok).toBe(true);
});
