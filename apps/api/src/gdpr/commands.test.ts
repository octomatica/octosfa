// GDPR commands (task 7.5, ADR-0091), scenario S7-4 against MinIO and the database of
// packages/db/gate/seed.sql: project A of client A is deleted; project A2 of the same client and
// project B of client B keep their rows and files.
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

async function put(key: string) {
  await minio.client.send(
    new PutObjectCommand({
      Bucket: minio.config.bucket,
      Key: key,
      Body: "x",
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
      "  devices to revoke: 1; sessions to revoke: 1; visits kept: 2",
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
