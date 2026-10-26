// GDPR commands (task 7.5, ADR-0091), scenario S7-4 against MinIO and the database of
// packages/db/gate/seed.sql: project A of client A is deleted; project A2 of the same client and
// project B of client B keep their rows and files. Chats (task M.7, ADR-0107): scenario C-9. The
// location log (task L.4, ADR-0124 п. 11): scenario G-8.
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { runSqlFile } from "@sfa/db/migrate";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { migratedDatabase, query } from "../../test/db.ts";
import { type Minio, startMinio } from "../../test/minio.ts";
import {
  type GdprIO,
  runAnonymizeUser,
  runDeleteClientData,
  runDeleteProjectData,
  runExportChatData,
  runExportLocationData,
  storageFromEnv,
} from "./commands.ts";
import { createProjectFiles, type ProjectFiles } from "./storage.ts";

const seed = fileURLToPath(new URL("../../../../packages/db/gate/seed.sql", import.meta.url));

const A = {
  tenant: "Gate tenant A",
  tenantId: "0a000000-0000-4000-8000-000000000001",
  project: "0a000000-0000-4000-8000-000000000002",
};
const A2 = "0a000000-0000-4000-8000-000000000012";
const B = "0b000000-0000-4000-8000-000000000002";
const MEMBER_A = "0a000000-0000-4000-8000-000000000003";
const MEMBER_B = "0b000000-0000-4000-8000-000000000003";

let minio: Minio;
let ownerUrl: string;
let files: ProjectFiles;

beforeAll(async () => {
  minio = await startMinio("gdpr-photos");
  files = createProjectFiles(minio.config);
});
afterAll(async () => {
  files?.close();
  await minio?.stop();
});

const keysOf = (project: string) => [
  `${project}/2026/10/v1/p1.jpg`,
  `${project}/2026/10/v1/p1_400.jpg`,
  `${project}/tasks/2026/10/t1/p2.jpg`,
  `exports/${project}/2026/10/e1.xlsx`,
];

/** Chats of packages/db/gate/seed.sql: the photo of member A in the team chat of project A. */
const CHAT_A = "0a000000-0000-4000-8000-000000000161";
const PHOTO_A = "0a000000-0000-4000-8000-000000000166";
const chatPhotoA = `${A.project}/chat/${CHAT_A}/${PHOTO_A}.jpg`;
const chatPhotoB =
  "0b000000-0000-4000-8000-000000000002/chat/0b000000-0000-4000-8000-000000000161/0b000000-0000-4000-8000-000000000166.xlsx";

async function put(key: string, body = "x") {
  await minio.client.send(
    new PutObjectCommand({
      Bucket: minio.config.bucket,
      Key: key,
      Body: body,
      ContentType: "image/jpeg",
    }),
  );
}

async function exists(key: string): Promise<boolean> {
  try {
    await minio.client.send(new GetObjectCommand({ Bucket: minio.config.bucket, Key: key }));
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  ({ ownerUrl } = await migratedDatabase());
  await runSqlFile(ownerUrl, seed);
  for (const p of [A.project, A2]) await files.remove(p);
  for (const p of [A.project, A2, B]) for (const k of keysOf(p)) await put(k);
});

function io(answer = "", extra: Partial<GdprIO> = {}) {
  const lines: string[] = [];
  const asked: string[] = [];
  return {
    lines,
    asked,
    io: {
      env: { DATABASE_URL_OWNER: ownerUrl },
      print: (l: string) => lines.push(l),
      ask: async (q: string) => {
        asked.push(q);
        return answer;
      },
      now: () => new Date("2026-10-23T10:00:00Z"),
      // The shared client stays open between tests.
      files: { ...files, close: () => {} },
      ...extra,
    } satisfies GdprIO,
  };
}

/** Rows of a project in a few tables that every slice fills. */
async function rows(project: string) {
  const [r] = await query<{ visits: number; photos: number; outlets: number; projects: number }>(
    ownerUrl,
    `SELECT (SELECT count(*)::int FROM visit WHERE project_id = $1) AS visits,
            (SELECT count(*)::int FROM photo WHERE project_id = $1) AS photos,
            (SELECT count(*)::int FROM outlet WHERE project_id = $1) AS outlets,
            (SELECT count(*)::int FROM project WHERE id = $1) AS projects`,
    [project],
  );
  return r;
}

describe("delete-project-data", () => {
  test("the report counts rows and objects and changes nothing", async () => {
    const before = await rows(A.project);
    const run = io();
    expect(
      await runDeleteProjectData(
        ["--tenant", "gate tenant a", "--project", "GATE PROJECT"],
        run.io,
      ),
    ).toBe(0);
    expect(run.lines[0]).toBe(
      `project Gate project (${A.project}) of client Gate tenant A, status draft`,
    );
    expect(run.lines).toContain("  visit: 2 row(s)");
    expect(run.lines).toContain("  accounts to anonymize (members of this project only): 2");
    expect(run.lines).toContain(`  storage ${A.project}/: 3 object(s), 3 bytes`);
    expect(run.lines).toContain(`  storage exports/${A.project}/: 1 object(s), 1 bytes`);
    expect(run.lines.at(-1)).toMatch(/^report only, nothing changed/);
    expect(run.asked).toEqual([]);
    expect(await rows(A.project)).toEqual(before);
    for (const k of keysOf(A.project)) expect(await exists(k)).toBe(true);
  });

  test("a wrong confirmation changes nothing", async () => {
    const before = await rows(A.project);
    const run = io("Gate project 2");
    expect(
      await runDeleteProjectData(
        ["--tenant", A.tenant, "--project", "Gate project", "--execute"],
        run.io,
      ),
    ).toBe(1);
    expect(run.lines.at(-1)).toBe("error: the confirmation does not match, nothing changed");
    expect(await rows(A.project)).toEqual(before);
    expect(await exists(keysOf(A.project)[0] as string)).toBe(true);
  });

  test("deletes rows and files of the project only (S7-4)", async () => {
    const a2 = await rows(A2);
    const b = await rows(B);
    const run = io("Gate project");
    expect(
      await runDeleteProjectData(
        ["--tenant", A.tenant, "--project", "Gate project", "--execute"],
        run.io,
      ),
    ).toBe(0);
    expect(run.asked).toHaveLength(1);
    expect(run.lines.at(-1)).toBe(
      `receipt: project ${A.project} "Gate project" of client "Gate tenant A" deleted at 2026-10-23T10:00:00.000Z`,
    );
    expect(run.lines.at(-2)).toMatch(/^deleted: \d+ row\(s\), 4 object\(s\); anonymized 2 account/);
    expect(await rows(A.project)).toEqual({ visits: 0, photos: 0, outlets: 0, projects: 0 });
    for (const k of keysOf(A.project)) expect(await exists(k)).toBe(false);
    expect(await rows(A2)).toEqual(a2);
    expect(await rows(B)).toEqual(b);
    for (const k of [...keysOf(A2), ...keysOf(B)]) expect(await exists(k)).toBe(true);

    // Again by name: the project is gone.
    const again = io("Gate project");
    expect(
      await runDeleteProjectData(["--tenant", A.tenant, "--project", "Gate project"], again.io),
    ).toBe(1);
    expect(again.lines).toEqual(["error: no such project of this client, nothing changed"]);
  });

  test("a re-run by id deletes files left after a crash", async () => {
    // The rows went, the second pass over the files did not happen.
    const crashed = io(A.project, {
      files: { ...files, remove: async () => 0, close: () => {} },
    });
    expect(await runDeleteProjectData(["--project", A.project, "--execute"], crashed.io)).toBe(1);
    expect(crashed.asked).toEqual([
      "This deletes the data irreversibly. Type the project name to confirm: ",
    ]);
    expect(crashed.lines.at(-1)).toBe("error: the confirmation does not match, nothing changed");

    const crash = io("Gate project", {
      files: { ...files, remove: async () => 0, close: () => {} },
    });
    expect(await runDeleteProjectData(["--project", A.project, "--execute"], crash.io)).toBe(1);
    expect(crash.lines.at(-1)).toBe(
      "error: not finished (4 object(s) left); run the command again",
    );
    expect((await rows(A.project))?.projects).toBe(0);

    const report = io();
    expect(await runDeleteProjectData(["--project", A.project], report.io)).toBe(0);
    expect(report.lines[0]).toBe(
      `project ${A.project} is not in the database (already deleted?); files only`,
    );

    const rerun = io(A.project.toUpperCase());
    expect(
      await runDeleteProjectData(["--project", A.project.toUpperCase(), "--execute"], rerun.io),
    ).toBe(1);
    const ok = io(A.project);
    expect(await runDeleteProjectData(["--project", A.project, "--execute"], ok.io)).toBe(0);
    expect(ok.lines.at(-1)).toBe(
      `receipt: project ${A.project} deleted at 2026-10-23T10:00:00.000Z`,
    );
    for (const k of keysOf(A.project)) expect(await exists(k)).toBe(false);
    expect(await exists(keysOf(A2)[0] as string)).toBe(true);

    const nothing = io();
    expect(await runDeleteProjectData(["--project", A.project], nothing.io)).toBe(0);
    expect(nothing.lines.at(-1)).toBe("nothing to delete");
  });

  test("refuses without arguments, the owner URL or storage", async () => {
    const run = io();
    expect(await runDeleteProjectData(["--project", "Gate project"], run.io)).toBe(1);
    expect(run.lines[0]).toMatch(/^usage:/);
    expect(await runDeleteProjectData(["--bogus"], run.io)).toBe(1);
    const noDb = io("", { env: {} });
    expect(await runDeleteProjectData(["--project", A.project], noDb.io)).toBe(1);
    expect(noDb.lines).toEqual(["error: not set: DATABASE_URL_OWNER"]);
    const noStorage = io();
    const { files: _, ...withoutFiles } = noStorage.io;
    expect(await runDeleteProjectData(["--project", A.project], withoutFiles)).toBe(1);
    expect(noStorage.lines).toEqual([
      "error: not set: S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY",
    ]);
  });

  test("storage settings come from the S3 variables of the API", () => {
    expect(storageFromEnv({ S3_BUCKET_PHOTOS: "b" })).toBeUndefined();
    expect(
      storageFromEnv({
        S3_BUCKET_PHOTOS: "b",
        S3_ACCESS_KEY_ID: "k",
        S3_SECRET_ACCESS_KEY: "s",
        S3_FORCE_PATH_STYLE: "true",
      }),
    ).toEqual({
      endpoint: undefined,
      region: "us-east-1",
      bucket: "b",
      forcePathStyle: true,
      accessKeyId: "k",
      secretAccessKey: "s",
    });
  });
});

describe("delete-client-data", () => {
  const tenants = async (id: string) =>
    (
      await query<{ n: number }>(ownerUrl, "SELECT count(*)::int AS n FROM tenant WHERE id = $1", [
        id,
      ])
    )[0]?.n;
  const name = async (id: string) =>
    (await query<{ name: string }>(ownerUrl, `SELECT name FROM "user" WHERE id = $1`, [id]))[0]
      ?.name;

  test("the report lists the projects and changes nothing", async () => {
    const before = await rows(A.project);
    const run = io();
    expect(await runDeleteClientData(["--tenant", "GATE TENANT A"], run.io)).toBe(0);
    expect(run.lines[0]).toBe(`client Gate tenant A (${A.tenantId}), status active, 2 project(s)`);
    expect(run.lines[1]).toMatch(
      new RegExp(
        `^  project Gate project \\(${A.project}\\), status draft: \\d+ row\\(s\\), 4 object\\(s\\), 4 bytes$`,
      ),
    );
    expect(run.lines[2]).toMatch(
      new RegExp(`^  project .+ \\(${A2}\\), .+, 4 object\\(s\\), 4 bytes$`),
    );
    expect(run.lines).toContain("  accounts to anonymize (members of this client only): 3");
    expect(run.lines.at(-1)).toMatch(/^report only, nothing changed/);
    expect(run.asked).toEqual([]);
    expect(await rows(A.project)).toEqual(before);
    expect(await tenants(A.tenantId)).toBe(1);
  });

  test("a wrong confirmation changes nothing", async () => {
    const run = io("Gate tenant B");
    expect(await runDeleteClientData(["--tenant", A.tenantId, "--execute"], run.io)).toBe(1);
    expect(run.lines.at(-1)).toBe("error: the confirmation does not match, nothing changed");
    expect((await rows(A.project))?.projects).toBe(1);
    expect(await exists(keysOf(A2)[0] as string)).toBe(true);
  });

  test("deletes every project, its files and the client; the other client stays", async () => {
    const b = await rows(B);
    const run = io("Gate tenant A");
    expect(await runDeleteClientData(["--tenant", "gate tenant a", "--execute"], run.io)).toBe(0);
    expect(run.asked).toEqual([
      "This deletes all data of the client irreversibly. Type the client name to confirm: ",
    ]);
    expect(run.lines.at(-1)).toBe(
      `receipt: client ${A.tenantId} "Gate tenant A" with 2 project(s) deleted at 2026-10-23T10:00:00.000Z`,
    );
    expect(run.lines.at(-2)).toMatch(/^deleted: \d+ row\(s\), 8 object\(s\); anonymized 3 account/);
    for (const p of [A.project, A2]) {
      expect(await rows(p)).toEqual({ visits: 0, photos: 0, outlets: 0, projects: 0 });
      for (const k of keysOf(p)) expect(await exists(k)).toBe(false);
    }
    expect(await tenants(A.tenantId)).toBe(0);
    expect(await name(MEMBER_A)).toMatch(/^Former employee \d+$/);
    expect(await rows(B)).toEqual(b);
    expect(await name(MEMBER_B)).toBe("Member B");
    for (const k of keysOf(B)) expect(await exists(k)).toBe(true);

    const again = io("Gate tenant A");
    expect(await runDeleteClientData(["--tenant", "Gate tenant A"], again.io)).toBe(1);
    expect(again.lines).toEqual(["error: no such client, nothing changed"]);
  });

  test("a member of another client keeps the account", async () => {
    await query(
      ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       SELECT tenant_id, id, $1, 'observer' FROM project WHERE id = $2`,
      [MEMBER_A, B],
    );
    const run = io("Gate tenant A");
    expect(await runDeleteClientData(["--tenant", A.tenant, "--execute"], run.io)).toBe(0);
    expect(await name(MEMBER_A)).toBe("Member A");
  });

  test("a re-run continues after a crash; the client row goes last", async () => {
    // Files are refused on the second project: its rows stay, the client too.
    let calls = 0;
    const crash = io("Gate tenant A", {
      files: {
        ...files,
        remove: async (p: string) => {
          calls += 1;
          if (p === A2) throw new Error("storage refused to delete");
          return files.remove(p);
        },
        close: () => {},
      },
    });
    await expect(
      runDeleteClientData(["--tenant", A.tenant, "--execute"], crash.io),
    ).rejects.toThrow("storage refused");
    expect(calls).toBe(3);
    expect(crash.lines.at(-1)).toBe(
      `deleting project ${(await query<{ name: string }>(ownerUrl, "SELECT name FROM project WHERE id = $1", [A2]))[0]?.name} (${A2})`,
    );
    expect((await rows(A.project))?.projects).toBe(0);
    expect((await rows(A2))?.projects).toBe(1);
    expect(await tenants(A.tenantId)).toBe(1);

    const report = io();
    expect(await runDeleteClientData(["--tenant", A.tenant], report.io)).toBe(0);
    expect(report.lines[0]).toBe(
      `client Gate tenant A (${A.tenantId}), status archived, 1 project(s)`,
    );

    const rerun = io("Gate tenant A");
    expect(await runDeleteClientData(["--tenant", A.tenant, "--execute"], rerun.io)).toBe(0);
    expect(await tenants(A.tenantId)).toBe(0);
    for (const k of keysOf(A2)) expect(await exists(k)).toBe(false);
  });

  test("files that do not go keep the rows and the client", async () => {
    const before = await rows(A.project);
    const stuck = io("Gate tenant A", {
      files: { ...files, remove: async () => 0, close: () => {} },
    });
    expect(await runDeleteClientData(["--tenant", A.tenant, "--execute"], stuck.io)).toBe(1);
    expect(stuck.lines.at(-1)).toBe(
      "error: not finished (4 object(s) left); run the command again",
    );
    expect(await rows(A.project)).toEqual(before);
    expect(await tenants(A.tenantId)).toBe(1);
    const rerun = io("Gate tenant A");
    expect(await runDeleteClientData(["--tenant", A.tenant, "--execute"], rerun.io)).toBe(0);
    expect(await tenants(A.tenantId)).toBe(0);
  });

  test("refuses without arguments, the owner URL or storage", async () => {
    const run = io();
    expect(await runDeleteClientData([], run.io)).toBe(1);
    expect(run.lines[0]).toMatch(/^usage:/);
    expect(await runDeleteClientData(["--bogus"], run.io)).toBe(1);
    const noDb = io("", { env: {} });
    expect(await runDeleteClientData(["--tenant", A.tenant], noDb.io)).toBe(1);
    expect(noDb.lines).toEqual(["error: not set: DATABASE_URL_OWNER"]);
    const noStorage = io();
    const { files: _, ...withoutFiles } = noStorage.io;
    expect(await runDeleteClientData(["--tenant", A.tenant], withoutFiles)).toBe(1);
    expect(noStorage.lines).toEqual([
      "error: not set: S3_BUCKET_PHOTOS, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY",
    ]);
  });
});

describe("anonymize-user", () => {
  const name = async (id: string) =>
    (await query<{ name: string }>(ownerUrl, `SELECT name FROM "user" WHERE id = $1`, [id]))[0]
      ?.name;

  test("reports, then anonymizes after the typed email", async () => {
    const report = io();
    expect(await runAnonymizeUser(["Member.A@example.test"], report.io)).toBe(0);
    expect(report.lines).toEqual([
      `account ${MEMBER_A}: Member A`,
      "  member of Gate project (client Gate tenant A) as field_worker",
      "  devices to revoke: 1; sessions to revoke: 1; visits kept: 2; chat messages kept: 1; location points to delete: 2",
      "report only, nothing changed; to anonymize irreversibly run again with --execute",
    ]);
    expect(await name(MEMBER_A)).toBe("Member A");

    const wrong = io("someone@example.test");
    expect(await runAnonymizeUser(["member.a@example.test", "--execute"], wrong.io)).toBe(1);
    expect(await name(MEMBER_A)).toBe("Member A");

    const run = io("MEMBER.A@example.test");
    expect(await runAnonymizeUser(["member.a@example.test", "--execute"], run.io)).toBe(0);
    expect(run.lines.at(-1)).toBe(
      `receipt: account ${MEMBER_A} anonymized as "Former employee 1" at 2026-10-23T10:00:00.000Z`,
    );
    expect(await name(MEMBER_A)).toBe("Former employee 1");
    expect((await rows(A.project))?.visits).toBe(2);

    const again = io();
    expect(await runAnonymizeUser(["member.a@example.test"], again.io)).toBe(1);
    const byNew = io();
    expect(await runAnonymizeUser(["former-employee-1@anonymized.invalid"], byNew.io)).toBe(0);
    expect(byNew.lines).toEqual(["Former employee 1 is anonymized already, nothing changed"]);
  });

  test("an account of several clients needs --all-clients", async () => {
    await query(
      ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       SELECT tenant_id, id, $1, 'observer' FROM project WHERE id = $2`,
      [MEMBER_B, A.project],
    );
    const refused = io("member.b@example.test");
    expect(await runAnonymizeUser(["member.b@example.test", "--execute"], refused.io)).toBe(1);
    expect(refused.lines.at(-1)).toMatch(/member of 2 clients/);
    expect(await name(MEMBER_B)).toBe("Member B");
    const run = io("member.b@example.test");
    expect(
      await runAnonymizeUser(["member.b@example.test", "--execute", "--all-clients"], run.io),
    ).toBe(0);
    expect(await name(MEMBER_B)).toBe("Former employee 1");
  });

  test("refuses a Platform admin, an unknown email and bad arguments", async () => {
    const admin = io();
    expect(await runAnonymizeUser(["admin@example.test", "--execute"], admin.io)).toBe(1);
    expect(admin.lines).toEqual([
      "error: a Platform admin is not a member of a client, nothing changed",
    ]);
    const unknown = io();
    expect(await runAnonymizeUser(["nobody@example.test"], unknown.io)).toBe(1);
    const usage = io();
    expect(await runAnonymizeUser([], usage.io)).toBe(1);
    expect(await runAnonymizeUser(["--bogus"], usage.io)).toBe(1);
    const noDb = io("", { env: {} });
    expect(await runAnonymizeUser(["a@b.c"], noDb.io)).toBe(1);
  });
});

describe("chats (C-9)", () => {
  let out: string;
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), "chat-export-"));
    await put(chatPhotoA, "photo-bytes");
    await put(chatPhotoB, "xlsx-bytes");
    return () => rm(out, { recursive: true, force: true });
  });

  async function exported(folder: string) {
    // biome-ignore lint/suspicious/noExplicitAny: the JSON of the export, checked field by field
    return JSON.parse(await readFile(join(folder, "chat-data.json"), "utf8")) as any;
  }

  test("exports the chats, messages and files of the person, then anonymizes them", async () => {
    const run = io();
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "MEMBER.A@example.test", "--out", out],
        run.io,
      ),
    ).toBe(0);
    const folder = join(out, `chat-export-${MEMBER_A}-20261023T100000Z`);
    expect(run.lines).toEqual([
      `project Gate project (${A.project}) of client Gate tenant A`,
      `account ${MEMBER_A}: Member A`,
      "  chats: 1; messages: 1 (deleted 0); attachments: 1 included (11 bytes), 0 gone",
      `written: ${folder}`,
    ]);
    // Texts are never printed: the output goes to the log of the request.
    expect(run.lines.join("\n")).not.toContain("Done, see the photo");

    const data = await exported(folder);
    expect(data).toMatchObject({
      exported_at: "2026-10-23T10:00:00.000Z",
      client: "Gate tenant A",
      project: { id: A.project, name: "Gate project" },
      person: { id: MEMBER_A, name: "Member A", email: "member.a@example.test" },
      chats: [{ id: CHAT_A, kind: "team", name: "Supervisor A", read_up_to_seq: 2, left_at: null }],
      messages: [
        {
          chat_id: CHAT_A,
          seq: 2,
          sent_at: "2026-10-16T09:05:00.000Z",
          text: "Done, see the photo",
          reply_to_seq: 1,
          card: null,
          deleted_at: null,
          attachments: [
            {
              kind: "photo",
              file_name: "stand.jpg",
              content_type: "image/jpeg",
              status: "included",
              file: `files/${PHOTO_A}.jpg`,
            },
          ],
        },
      ],
    });
    // Only the person's own messages: the supervisor's message is not there.
    expect(JSON.stringify(data)).not.toContain("Please check the promo stand");
    expect(await readdir(join(folder, "files"))).toEqual([`${PHOTO_A}.jpg`]);
    expect(await readFile(join(folder, "files", `${PHOTO_A}.jpg`), "utf8")).toBe("photo-bytes");

    // Then anonymization: the messages stay, chats show the new name of the author.
    const anon = io("member.a@example.test");
    expect(await runAnonymizeUser(["member.a@example.test", "--execute"], anon.io)).toBe(0);
    const authors = await query<{ text: string; name: string }>(
      ownerUrl,
      `SELECT m.text, u.name FROM chat_message m JOIN "user" u ON u.id = m.author_id
        WHERE m.chat_id = $1 ORDER BY m.seq`,
      [CHAT_A],
    );
    expect(authors).toEqual([
      { text: "Please check the promo stand", name: "Supervisor A" },
      { text: "Done, see the photo", name: "Former employee 1" },
    ]);
    // The old email no longer finds the person.
    const after = io();
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "member.a@example.test", "--out", out],
        after.io,
      ),
    ).toBe(1);
  });

  test("a deleted message, a file gone from storage and a direct chat", async () => {
    const SUPERVISOR = "0a000000-0000-4000-8000-000000000083";
    const DIRECT = "0a000000-0000-4000-8000-000000000191";
    await query(
      ownerUrl,
      `INSERT INTO chat (id, tenant_id, project_id, kind, created_by, direct_user_a, direct_user_b, last_seq)
       VALUES ($1, $2, $3, 'direct', $4, $5, $4, 2)`,
      [DIRECT, A.tenantId, A.project, SUPERVISOR, MEMBER_A],
    );
    await query(
      ownerUrl,
      `INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text, deleted_at,
                                entity_kind, entity_id, created_at, expires_at)
       VALUES ('0a000000-0000-4000-8000-000000000192', $1, $2, $3, 1, $4, '', now(), NULL, NULL,
               '2026-10-17 08:00+00', '2027-10-17 08:00+00'),
              ('0a000000-0000-4000-8000-000000000193', $1, $2, $3, 2, $4, 'At the outlet', NULL,
               'outlet', '0a000000-0000-4000-8000-000000000021', '2026-10-17 08:01+00', '2027-10-17 08:01+00')`,
      [A.tenantId, A.project, DIRECT, MEMBER_A],
    );
    await query(
      ownerUrl,
      `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position, kind,
                                   storage_key, content_type, size_bytes, file_name, uploaded_at,
                                   expires_at, deleted_at)
       VALUES ('0a000000-0000-4000-8000-000000000194', $1, $2, $3,
               '0a000000-0000-4000-8000-000000000192', 0, 'file', $4, 'application/pdf', 10,
               'old.pdf', now(), now() + interval '1 day', now()),
              ('0a000000-0000-4000-8000-000000000195', $1, $2, $3,
               '0a000000-0000-4000-8000-000000000193', 0, 'photo', $5, 'image/jpeg', 10,
               'lost.jpg', now(), now() + interval '1 day', NULL),
              ('0a000000-0000-4000-8000-000000000196', $1, $2, $3,
               '0a000000-0000-4000-8000-000000000193', 1, 'photo', $6, 'image/jpeg', 10,
               'never.jpg', NULL, now() + interval '1 day', NULL)`,
      [
        A.tenantId,
        A.project,
        DIRECT,
        `${A.project}/chat/${DIRECT}/0a000000-0000-4000-8000-000000000194.pdf`,
        `${A.project}/chat/${DIRECT}/0a000000-0000-4000-8000-000000000195.jpg`,
        `${A.project}/chat/${DIRECT}/0a000000-0000-4000-8000-000000000196.jpg`,
      ],
    );
    const run = io();
    expect(
      await runExportChatData(
        [
          "--tenant",
          "gate tenant a",
          "--project",
          "gate project",
          "--user",
          "member.a@example.test",
          "--out",
          out,
        ],
        run.io,
      ),
    ).toBe(0);
    expect(run.lines).toContain(
      "  chats: 2; messages: 3 (deleted 1); attachments: 1 included (11 bytes), 3 gone",
    );
    const data = await exported(join(out, `chat-export-${MEMBER_A}-20261023T100000Z`));
    // A direct chat has no member rows in this test: the person wrote to it.
    expect(data.chats[1]).toMatchObject({
      id: DIRECT,
      kind: "direct",
      name: "Supervisor A",
      joined_at: null,
    });
    expect(data.messages.slice(1)).toMatchObject([
      {
        seq: 1,
        text: "",
        deleted_at: expect.any(String),
        attachments: [{ file_name: "old.pdf", status: "deleted", file: null }],
      },
      {
        seq: 2,
        text: "At the outlet",
        card: { kind: "outlet", id: "0a000000-0000-4000-8000-000000000021" },
        attachments: [
          { file_name: "lost.jpg", status: "missing", file: null },
          { file_name: "never.jpg", status: "not_uploaded", file: null },
        ],
      },
    ]);

    // The same second again: the folder is not overwritten.
    const again = io();
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "member.a@example.test", "--out", out],
        again.io,
      ),
    ).toBe(1);
    expect(again.lines.at(-1)).toMatch(/exists already, nothing written$/);
  });

  test("a storage error removes the partial export", async () => {
    const run = io("", {
      files: {
        ...files,
        get: async () => {
          throw new Error("storage is down");
        },
        close: () => {},
      },
    });
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "member.a@example.test", "--out", out],
        run.io,
      ),
    ).toBe(1);
    expect(run.lines.at(-1)).toBe(
      "error: storage is down; the partial export was removed, nothing written",
    );
    expect(await readdir(out)).toEqual([]);
  });

  test("a chat left without writing, other projects and other people's files stay out", async () => {
    const SUPERVISOR = "0a000000-0000-4000-8000-000000000083";
    // Member A left a group of project A without writing to it.
    await query(
      ownerUrl,
      `INSERT INTO chat (id, tenant_id, project_id, kind, title, created_by)
       VALUES ('0a000000-0000-4000-8000-000000000181', $1, $2, 'group', 'Weekend', $3)`,
      [A.tenantId, A.project, SUPERVISOR],
    );
    await query(
      ownerUrl,
      `INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id, joined_at, left_at)
       VALUES ($1, $2, '0a000000-0000-4000-8000-000000000181', $3,
               '2026-10-10 08:00+00', '2026-10-12 08:00+00')`,
      [A.tenantId, A.project, MEMBER_A],
    );
    // A file of the supervisor in the same team chat; a message of member A in project A2.
    await query(
      ownerUrl,
      `INSERT INTO chat_attachment (id, tenant_id, project_id, chat_id, message_id, position, kind,
                                   storage_key, content_type, size_bytes, file_name, uploaded_at,
                                   expires_at)
       VALUES ('0a000000-0000-4000-8000-000000000167', $1, $2, $3,
               '0a000000-0000-4000-8000-000000000164', 0, 'file', $4, 'application/pdf', 3,
               'plan.pdf', now(), now() + interval '1 day')`,
      [
        A.tenantId,
        A.project,
        CHAT_A,
        `${A.project}/chat/${CHAT_A}/0a000000-0000-4000-8000-000000000167.pdf`,
      ],
    );
    await put(`${A.project}/chat/${CHAT_A}/0a000000-0000-4000-8000-000000000167.pdf`, "pdf");
    await query(
      ownerUrl,
      `INSERT INTO project_membership (tenant_id, project_id, user_id, role)
       VALUES ($1, $2, $3, 'field_worker')`,
      [A.tenantId, A2, MEMBER_A],
    );
    await query(
      ownerUrl,
      `INSERT INTO chat_member (tenant_id, project_id, chat_id, user_id)
       VALUES ($1, $2, '0a000000-0000-4000-8000-000000000171', $3)`,
      [A.tenantId, A2, MEMBER_A],
    );
    await query(
      ownerUrl,
      `UPDATE chat SET last_seq = 2 WHERE id = '0a000000-0000-4000-8000-000000000171';
       INSERT INTO chat_message (id, tenant_id, project_id, chat_id, seq, author_id, text, expires_at)
       VALUES ('0a000000-0000-4000-8000-000000000175', '${A.tenantId}', '${A2}',
               '0a000000-0000-4000-8000-000000000171', 2, '${MEMBER_A}', 'Saturday is mine',
               now() + interval '1 year')`,
    );

    const run = io();
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "member.a@example.test", "--out", out],
        run.io,
      ),
    ).toBe(0);
    const folder = join(out, `chat-export-${MEMBER_A}-20261023T100000Z`);
    const data = await exported(folder);
    expect(data.chats).toMatchObject([
      { id: CHAT_A },
      {
        id: "0a000000-0000-4000-8000-000000000181",
        kind: "group",
        name: "Weekend",
        joined_at: "2026-10-10T08:00:00.000Z",
        left_at: "2026-10-12T08:00:00.000Z",
        read_up_to_seq: 0,
      },
    ]);
    expect(data.messages).toHaveLength(1);
    expect(JSON.stringify(data)).not.toContain("Saturday is mine");
    expect(JSON.stringify(data)).not.toContain("plan.pdf");
    expect(await readdir(join(folder, "files"))).toEqual([`${PHOTO_A}.jpg`]);

    // The export of project A2 has the message there and nothing of project A.
    const a2 = io("", { now: () => new Date("2026-10-23T10:00:01Z") });
    expect(
      await runExportChatData(
        ["--project", A2, "--user", "member.a@example.test", "--out", out],
        a2.io,
      ),
    ).toBe(0);
    const other = await exported(join(out, `chat-export-${MEMBER_A}-20261023T100001Z`));
    expect(other.messages).toMatchObject([{ seq: 2, text: "Saturday is mine" }]);
    expect(other.chats).toMatchObject([{ id: "0a000000-0000-4000-8000-000000000171" }]);
    expect(JSON.stringify(other)).not.toContain("Done, see the photo");
  });

  test("a person without chat data, unknown project or account, bad arguments", async () => {
    const none = io();
    expect(
      await runExportChatData(
        ["--project", A2, "--user", "member.a@example.test", "--out", out],
        none.io,
      ),
    ).toBe(0);
    expect(none.lines.at(-1)).toBe("no chat data of this person in the project, nothing written");
    expect(await readdir(out)).toEqual([]);

    const project = io();
    expect(
      await runExportChatData(
        [
          "--tenant",
          A.tenant,
          "--project",
          "Nope",
          "--user",
          "member.a@example.test",
          "--out",
          out,
        ],
        project.io,
      ),
    ).toBe(1);
    expect(project.lines).toEqual(["error: no such project, nothing written"]);
    const account = io();
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "nobody@example.test", "--out", out],
        account.io,
      ),
    ).toBe(1);
    expect(account.lines.at(-1)).toMatch(/^error: no account with this email/);

    const usage = io();
    expect(await runExportChatData(["--project", A.project, "--out", out], usage.io)).toBe(1);
    expect(
      await runExportChatData(
        ["--project", "Gate project", "--user", "a@b.c", "--out", out],
        usage.io,
      ),
    ).toBe(1);
    expect(await runExportChatData(["--bogus"], usage.io)).toBe(1);
    expect(usage.lines.filter((l) => l.startsWith("usage:"))).toHaveLength(2);
    const noDb = io("", { env: {} });
    expect(
      await runExportChatData(["--project", A.project, "--user", "a@b.c", "--out", out], noDb.io),
    ).toBe(1);
    expect(noDb.lines).toEqual(["error: not set: DATABASE_URL_OWNER"]);
    const noStorage = io();
    const { files: _, ...withoutFiles } = noStorage.io;
    expect(
      await runExportChatData(
        ["--project", A.project, "--user", "a@b.c", "--out", out],
        withoutFiles,
      ),
    ).toBe(1);
  });

  test("deleting the project leaves no chat rows and no files under {project}/chat/", async () => {
    const run = io("Gate project");
    expect(await runDeleteProjectData(["--project", A.project, "--execute"], run.io)).toBe(0);
    const [left] = await query<{ chats: number; members: number; messages: number; files: number }>(
      ownerUrl,
      `SELECT (SELECT count(*)::int FROM chat WHERE project_id = $1) AS chats,
              (SELECT count(*)::int FROM chat_member WHERE project_id = $1) AS members,
              (SELECT count(*)::int FROM chat_message WHERE project_id = $1) AS messages,
              (SELECT count(*)::int FROM chat_attachment WHERE project_id = $1) AS files`,
      [A.project],
    );
    expect(left).toEqual({ chats: 0, members: 0, messages: 0, files: 0 });
    expect(await exists(chatPhotoA)).toBe(false);
    expect(await exists(chatPhotoB)).toBe(true);
  });
});

describe("location log (G-8)", () => {
  let out: string;
  beforeEach(async () => {
    out = await mkdtemp(join(tmpdir(), "location-export-"));
    return () => rm(out, { recursive: true, force: true });
  });

  const points = async (user: string) =>
    (
      await query<{ n: number }>(
        ownerUrl,
        "SELECT count(*)::int AS n FROM location_point WHERE user_id = $1",
        [user],
      )
    )[0]?.n;

  test("exports the points of the person as CSV, then anonymization deletes them", async () => {
    const run = io();
    expect(
      await runExportLocationData(
        [
          "--tenant",
          A.tenant,
          "--project",
          "Gate project",
          "--user",
          "member.a@example.test",
          "--out",
          out,
        ],
        run.io,
      ),
    ).toBe(0);
    const file = join(out, `location-export-${MEMBER_A}-20261023T100000Z.csv`);
    expect(run.lines).toEqual([
      `project Gate project (${A.project}) of client Gate tenant A`,
      `account ${MEMBER_A}: Member A`,
      "  points: 2, measured from 2026-10-16T08:00:00.000Z to 2026-10-16T08:40:00.000Z",
      `written: ${file}`,
    ]);
    // Coordinates are never printed: the output goes to the log of the request.
    expect(run.lines.join("\n")).not.toContain("52.2");
    const csv = (await readFile(file, "utf8")).split("\n");
    expect(csv[0]).toBe("measured_at,source,lat,lon,accuracy_m,visit_id,received_at,clock_skew_ms");
    expect(csv[1]).toMatch(
      /^2026-10-16T08:00:00\.000Z,visit_start,52\.2297,21\.0122,8\.5,0a000000-0000-4000-8000-000000000025,\S+Z,1200$/,
    );
    expect(csv[2]).toMatch(/^2026-10-16T08:40:00\.000Z,day_map,52\.2301,21\.015,15,,\S+Z,1200$/);
    expect(csv.slice(3)).toEqual([""]);

    // The same second again: the file is not overwritten.
    const again = io();
    expect(
      await runExportLocationData(
        ["--project", A.project, "--user", "member.a@example.test", "--out", out],
        again.io,
      ),
    ).toBe(1);
    expect(again.lines.at(-1)).toBe(`error: ${file} exists already, nothing written`);

    const anon = io("member.a@example.test");
    expect(await runAnonymizeUser(["member.a@example.test", "--execute"], anon.io)).toBe(0);
    expect(await points(MEMBER_A)).toBe(0);
    // Points of other people stay.
    expect(await points(MEMBER_B)).toBe(1);
    const after = io();
    expect(
      await runExportLocationData(
        ["--project", A.project, "--user", "former-employee-1@anonymized.invalid", "--out", out],
        after.io,
      ),
    ).toBe(0);
    expect(after.lines.at(-1)).toBe(
      "no location points of this person in the project, nothing written",
    );

    // A batch that arrives after the anonymization: the repeat by the new address deletes it.
    await query(
      ownerUrl,
      `INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m,
                                   measured_at, clock_skew_ms)
       VALUES ('0a000000-0000-4000-8000-00000000019a', $1, $2, $3, 'day_map', 52.23, 21.01, 5,
               '2026-10-16 10:00+00', 0)`,
      [A.tenantId, A.project, MEMBER_A],
    );
    const late = io();
    expect(await runAnonymizeUser(["former-employee-1@anonymized.invalid"], late.io)).toBe(0);
    expect(late.lines).toEqual([
      "Former employee 1 is anonymized already; location points arrived later: 1; to delete them run again with --execute",
    ]);
    expect(await points(MEMBER_A)).toBe(1);
    const repeat = io();
    expect(
      await runAnonymizeUser(["former-employee-1@anonymized.invalid", "--execute"], repeat.io),
    ).toBe(0);
    expect(repeat.lines).toEqual([
      "Former employee 1 is anonymized already; deleted 1 location point(s) that arrived later",
    ]);
    expect(await points(MEMBER_A)).toBe(0);
  });

  test("refuses an unknown project or email and bad arguments", async () => {
    const usage = io();
    expect(await runExportLocationData(["--project", "Gate project"], usage.io)).toBe(1);
    expect(usage.lines[0]).toMatch(/^usage: export-location-data/);
    expect(await runExportLocationData(["--bogus"], usage.io)).toBe(1);
    const project = io();
    expect(
      await runExportLocationData(
        ["--project", "0a000000-0000-4000-8000-0000000000ff", "--user", "a@b.c", "--out", out],
        project.io,
      ),
    ).toBe(1);
    expect(project.lines).toEqual(["error: no such project, nothing written"]);
    const email = io();
    expect(
      await runExportLocationData(
        ["--project", A.project, "--user", "nobody@example.test", "--out", out],
        email.io,
      ),
    ).toBe(1);
    const noDb = io("", { env: {} });
    expect(
      await runExportLocationData(
        ["--project", A.project, "--user", "a@b.c", "--out", out],
        noDb.io,
      ),
    ).toBe(1);
    expect(await readdir(out)).toEqual([]);
  });
});
