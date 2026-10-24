// The demo conversation of the messenger (task M.12, ADR-0115) against Postgres and MinIO in
// containers: it refuses while the messenger is off, then writes «Announcements» with a PDF, the
// team chat with a task card and a photo answer, a direct chat with the office; a rerun adds
// nothing; the demo photo can be made due now for C-8.
import { readFile } from "node:fs/promises";
import { createAppDatabase } from "@sfa/db";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Harness, harness, IDS, PASSWORD, USERS } from "../test/auth-fixture.ts";
import { query } from "../test/db.ts";
import { type Minio, startMinio } from "../test/minio.ts";
import { mobileToken, seedVisits } from "../test/visits-fixture.ts";
import { SURFACES } from "./app.ts";
import { type DemoChatDeps, DemoChatError, seedDemoChats } from "./demo-chats.ts";
import { expireDemoChatFiles } from "./modules/chat/index.ts";
import { createS3PhotoStorage } from "./modules/visits/index.ts";

const ADMIN = SURFACES.admin.prefix;
const MOBILE = SURFACES.mobile.prefix;
const P = IDS.project;
const OPTIONS = { projectId: P, adminEmail: USERS.projectAdmin.email, seed: "test" };

let minio: Minio;
let h: Harness;
let deps: DemoChatDeps;
let pa = "";
let appDb: ReturnType<typeof createAppDatabase>;

async function adminToken(email: string): Promise<string> {
  const res = await h.app.inject({
    method: "POST",
    url: `${ADMIN}/auth/login`,
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().access_token;
}

async function get(token: string, surface: string, path: string) {
  const res = await h.app.inject({
    method: "GET",
    url: `${surface}/projects/${P}${path}`,
    headers: { authorization: `Bearer ${token}` },
  });
  expect(res.statusCode).toBe(200);
  return res.json();
}

beforeAll(async () => {
  minio = await startMinio();
  h = await harness(undefined, {
    async seed(db) {
      await seedVisits(db);
      await query(
        db.ownerUrl,
        "UPDATE project_membership SET supervisor_id = $1 WHERE user_id = $2",
        [USERS.supervisor.id, USERS.fieldWorker.id],
      );
    },
    storage: createS3PhotoStorage(minio.config),
    start: new Date(),
  });
  appDb = createAppDatabase(h.db.appUrl);
  pa = await adminToken(USERS.projectAdmin.email);
  const tokens = new Map<string, string>();
  deps = {
    app: h.app,
    async token(email, surface) {
      const key = `${surface}:${email}`;
      const known = tokens.get(key);
      if (known) return known;
      const token = surface === "admin" ? await adminToken(email) : await mobileToken(h, email);
      tokens.set(key, token);
      return token;
    },
    async upload(url, headers, body) {
      const res = await fetch(url, { method: "PUT", headers, body });
      expect(res.status).toBe(200);
    },
    photo: await readFile(new URL("../scripts/demo-photos/shelf-3.jpg", import.meta.url)),
    log: () => {},
  };
}, 180_000);

afterAll(async () => {
  await appDb?.close();
  await h?.close();
  await minio?.stop();
});

describe("demo chats", () => {
  test("refuse while the messenger is off: the switch stays the Project admin's", async () => {
    await expect(seedDemoChats(deps, OPTIONS)).rejects.toBeInstanceOf(DemoChatError);
  });

  test("a named supervisor must lead field workers", async () => {
    await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/settings`,
      headers: { authorization: `Bearer ${pa}` },
      payload: { messenger_enabled: true },
    });
    await expect(
      seedDemoChats(deps, { ...OPTIONS, supervisorEmail: USERS.fieldWorker.email }),
    ).rejects.toThrow(/is not a supervisor with field workers/);
  });

  test("write every kind of chat; a rerun adds nothing; the photo can be due now", async () => {
    const on = await h.app.inject({
      method: "PATCH",
      url: `${ADMIN}/projects/${P}/settings`,
      headers: { authorization: `Bearer ${pa}` },
      payload: { messenger_enabled: true },
    });
    expect(on.statusCode).toBe(200);
    // A task of the field worker for the card.
    const task = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/tasks`,
      headers: { authorization: `Bearer ${pa}` },
      payload: {
        items: [
          {
            outlet_id: (await get(pa, ADMIN, "/outlets?limit=1")).outlets[0].id,
            assignee_id: USERS.fieldWorker.id,
          },
        ],
        due_date: "2030-01-01",
        description: "Put up the new display",
        photo_required: false,
      },
    });
    expect(task.statusCode).toBe(201);
    const taskId = task.json().tasks[0].id;

    const summary = await seedDemoChats(deps, {
      ...OPTIONS,
      supervisorEmail: USERS.supervisor.email.toUpperCase(),
    });
    expect(summary.chats).toEqual(["announcements", "team", "direct"]);
    expect(summary.attachments).toBe(2);
    expect(summary.photoId).not.toBeNull();
    expect(summary.messages).toBe(5);

    const worker = await deps.token(USERS.fieldWorker.email, "mobile");
    const chats = (await get(worker, MOBILE, "/chats")).chats as {
      id: string;
      kind: string;
      unread_count: number;
    }[];
    const team = chats.find((c) => c.kind === "team");
    const announcements = chats.find((c) => c.kind === "announcements");
    expect(chats.filter((c) => c.kind === "direct")).toHaveLength(1);
    const teamMessages = (await get(worker, MOBILE, `/chats/${team?.id}/messages`)).messages;
    expect(teamMessages).toHaveLength(2);
    expect(teamMessages[0].entity).toEqual({ kind: "task", id: taskId });
    expect(teamMessages[1].reply_to.id).toBe(teamMessages[0].id);
    expect(teamMessages[1].attachments[0]).toMatchObject({ kind: "photo", deleted: false });
    const news = (await get(worker, MOBILE, `/chats/${announcements?.id}/messages`)).messages;
    expect(news[0].attachments[0]).toMatchObject({
      kind: "file",
      content_type: "application/pdf",
      file_name: "planogram-week-44.pdf",
    });
    expect(announcements?.unread_count).toBe(1);

    // Again, after a later task of the worker came: the card would point to it now, but the
    // message of this id stays as it was; nothing new.
    const later = await h.app.inject({
      method: "POST",
      url: `${ADMIN}/projects/${P}/tasks`,
      headers: { authorization: `Bearer ${pa}` },
      payload: {
        items: [
          {
            outlet_id: (await get(pa, ADMIN, "/outlets?limit=1")).outlets[0].id,
            assignee_id: USERS.fieldWorker.id,
          },
        ],
        due_date: "2031-01-01",
        description: "Another display",
        photo_required: false,
      },
    });
    expect(later.statusCode).toBe(201);
    const again = await seedDemoChats(deps, {
      ...OPTIONS,
      supervisorEmail: USERS.supervisor.email,
    });
    // The first message of the team chat would differ now: it is not counted, nothing breaks.
    expect(again.messages).toBe(summary.messages - 1);
    expect((await get(worker, MOBILE, `/chats/${team?.id}/messages`)).messages[0].entity).toEqual({
      kind: "task",
      id: taskId,
    });
    expect((await get(worker, MOBILE, `/chats/${team?.id}/messages`)).messages).toHaveLength(2);
    expect(
      (await get(worker, MOBILE, `/chats/${announcements?.id}/messages`)).messages,
    ).toHaveLength(1);

    // C-8: the photo is due now; other files keep their term.
    const scope = { tenantId: IDS.tenant, projectId: P };
    const now = new Date();
    expect(
      await expireDemoChatFiles(appDb, scope, { ids: [], count: 1, days: 0, now }),
    ).toMatchObject({ files: 0 });
    expect(
      await expireDemoChatFiles(appDb, scope, {
        ids: [summary.photoId as string],
        count: 1,
        days: 0,
        now,
      }),
    ).toEqual({ files: 1, expiresAt: now });
    const [row] = await query(
      h.db.ownerUrl,
      "SELECT expires_at FROM chat_attachment WHERE id = $1",
      [summary.photoId],
    );
    expect(new Date(row?.expires_at).getTime()).toBe(now.getTime());
    // Only files: the PDF of «Announcements», not the photo.
    expect(
      await expireDemoChatFiles(appDb, scope, { kind: "file", count: 5, days: 3, now }),
    ).toMatchObject({ files: 1 });
    const kinds = await query(
      h.db.ownerUrl,
      "SELECT kind, expires_at FROM chat_attachment WHERE project_id = $1 ORDER BY kind",
      [P],
    );
    expect(kinds.map((k) => [k.kind, new Date(k.expires_at).getTime()])).toEqual([
      ["photo", now.getTime()],
      ["file", now.getTime() + 3 * 86_400_000],
    ]);
  });
});
