// GDPR erasure (task 7.5, ADR-0091) against gate/seed.sql: project A has a row in every table of
// project data; project A2 (same client) and B (other client) must stay as they were.
import { beforeEach, describe, expect, test } from "vitest";
import { A, A2, ADMIN_USER, B, migratedDatabase, ownerQuery, SUPERVISOR_A } from "../test/db.ts";
import {
  ANONYMIZED_DOMAIN,
  anonymizeAccount,
  archiveProject,
  archiveTenant,
  BATCHED_TABLES,
  chatExport,
  createOwnerPool,
  deleteLatePoints,
  eraseProject,
  eraseTenant,
  FINAL_ONLY_TABLES,
  findAccount,
  findProjects,
  findTenant,
  KEPT_TABLES,
  locationExport,
  projectInventory,
  tenantAccountsToAnonymize,
} from "./erasure.ts";

let ownerUrl: string;
beforeEach(async () => {
  ({ ownerUrl } = await migratedDatabase());
});

const quote = (t: string) =>
  t
    .split(".")
    .map((p) => `"${p}"`)
    .join(".");

/** Tables of `public` and `rpt` with a `project_id` column; partitions left out. */
async function projectTables(): Promise<string[]> {
  const rows = await ownerQuery<{ t: string }>(
    ownerUrl,
    `SELECT CASE WHEN n.nspname = 'public' THEN c.relname ELSE n.nspname || '.' || c.relname END AS t
       FROM pg_attribute a
       JOIN pg_class c ON c.oid = a.attrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE a.attname = 'project_id' AND NOT a.attisdropped
        AND n.nspname IN ('public', 'rpt') AND c.relkind IN ('r', 'p') AND NOT c.relispartition
      ORDER BY 1`,
  );
  return rows.map((r) => r.t);
}

/** Rows per table of a project, every project table. */
async function rowsOf(project: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const t of await projectTables()) {
    const [r] = await ownerQuery<{ n: number }>(
      ownerUrl,
      `SELECT count(*)::int AS n FROM ${quote(t)} WHERE project_id = $1`,
      [project],
    );
    out[t] = r?.n ?? 0;
  }
  const [p] = await ownerQuery<{ n: number }>(
    ownerUrl,
    "SELECT count(*)::int AS n FROM project WHERE id = $1",
    [project],
  );
  out.project = p?.n ?? 0;
  return out;
}

const user = async (id: string) =>
  (
    await ownerQuery<{ name: string; email: string; password_hash: string | null; d: boolean }>(
      ownerUrl,
      `SELECT name, email, password_hash, deactivated_at IS NOT NULL AS d FROM "user" WHERE id = $1`,
      [id],
    )
  )[0];

test("every table with project rows is deleted or kept on purpose", async () => {
  const listed = [...BATCHED_TABLES, ...FINAL_ONLY_TABLES, ...KEPT_TABLES].sort();
  expect(listed).toEqual(await projectTables());
});

describe("eraseProject", () => {
  test("finds the project by names ignoring case or by id", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      const [byId] = await findProjects(pool, { project: A.project });
      expect(byId).toMatchObject({ id: A.project, tenantId: A.tenant });
      const byName = await findProjects(pool, {
        tenant: byId?.tenantName.toUpperCase() ?? "",
        project: byId?.name.toUpperCase() ?? "",
      });
      expect(byName.map((p) => p.id)).toEqual([A.project]);
      expect(await findProjects(pool, { tenant: "nobody", project: byId?.name ?? "" })).toEqual([]);
    } finally {
      await pool.end();
    }
  });

  test("the inventory counts and changes nothing", async () => {
    const before = await rowsOf(A.project);
    const pool = createOwnerPool(ownerUrl);
    try {
      const inventory = await projectInventory(pool, A.project);
      for (const { table, rows } of inventory.tables) expect(rows).toBe(before[table]);
      // Member A and Supervisor A are members of project A only.
      expect(inventory.accountsToAnonymize).toBe(2);
    } finally {
      await pool.end();
    }
    expect(await rowsOf(A.project)).toEqual(before);
  });

  test("deletes every row of the project, other projects and clients untouched", async () => {
    const a2 = await rowsOf(A2.project);
    const b = await rowsOf(B.project);
    const kept = await ownerQuery(ownerUrl, "SELECT * FROM platform_access_log ORDER BY id");

    const pool = createOwnerPool(ownerUrl);
    try {
      expect(await archiveProject(pool, A.project)).toBe(true);
      // Batches of 1: every table goes through more than one round.
      const result = await eraseProject(pool, A.project, { batchSize: 1 });
      expect(result.deleted.project).toBe(1);
      expect(result.deleted.visit).toBeGreaterThan(0);
      expect(result.anonymized).toBe(2);
      expect(await archiveProject(pool, A.project)).toBe(false);
      // Again: nothing to do.
      expect(await eraseProject(pool, A.project)).toEqual({ deleted: {}, anonymized: 0 });
    } finally {
      await pool.end();
    }

    const left = await rowsOf(A.project);
    expect(Object.entries(left).filter(([t, n]) => n > 0 && t !== "platform_access_log")).toEqual(
      [],
    );
    expect(await rowsOf(A2.project)).toEqual(a2);
    expect(await rowsOf(B.project)).toEqual(b);
    expect(await ownerQuery(ownerUrl, "SELECT * FROM platform_access_log ORDER BY id")).toEqual(
      kept,
    );
    // Members of project A only are anonymized; the Platform admin and members elsewhere are not.
    expect(await user(A.user)).toMatchObject({ name: "Former employee 1", d: true });
    expect(await user(SUPERVISOR_A)).toMatchObject({ name: "Former employee 2" });
    expect(await user(A2.user)).toMatchObject({ name: "Member A2" });
    expect(await user(ADMIN_USER)).toMatchObject({ name: "Platform admin" });
    // config_version is immutable again.
    const [v] = await ownerQuery<{ id: string }>(ownerUrl, "SELECT id FROM config_version LIMIT 1");
    await expect(
      ownerQuery(ownerUrl, "DELETE FROM config_version WHERE id = $1", [v?.id]),
    ).rejects.toThrow();
  });

  test("a re-run after a crash finishes the deletion", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      let batches = 0;
      await expect(
        eraseProject(pool, A.project, {
          batchSize: 1,
          onBatch: () => {
            batches += 1;
            if (batches === 5) throw new Error("crash");
          },
        }),
      ).rejects.toThrow("crash");
      // The committed batches stay deleted, the project is still there.
      expect((await rowsOf(A.project)).project).toBe(1);
      const result = await eraseProject(pool, A.project);
      expect(result.deleted.project).toBe(1);
    } finally {
      await pool.end();
    }
    const left = await rowsOf(A.project);
    expect(Object.entries(left).filter(([t, n]) => n > 0 && t !== "platform_access_log")).toEqual(
      [],
    );
  });

  test("a row written after the batches is deleted by the final transaction", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      await eraseProject(pool, A.project, {
        onBatch: async (table) => {
          // A mart event arriving after its table was emptied.
          if (table !== "outlet") return;
          await ownerQuery(
            ownerUrl,
            `INSERT INTO rpt_outbox (tenant_id, project_id, kind, payload)
             VALUES ($1, $2, 'outlet_changed', '{}')`,
            [A.tenant, A.project],
          );
        },
      });
    } finally {
      await pool.end();
    }
    expect((await rowsOf(A.project)).rpt_outbox).toBe(0);
  });
});

describe("eraseTenant", () => {
  test("finds the client with its projects, deletes it once the projects are gone", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      const byName = await findTenant(pool, "GATE TENANT A");
      expect(byName?.id).toBe(A.tenant);
      expect(byName?.projects.map((p) => p.id).sort()).toEqual([A.project, A2.project].sort());
      expect(byName?.projects[0]?.tenantName).toBe("Gate tenant A");
      expect((await findTenant(pool, A.tenant))?.name).toBe("Gate tenant A");
      expect(await findTenant(pool, "Nobody")).toBeUndefined();
      expect(await tenantAccountsToAnonymize(pool, A.tenant)).toBe(3);

      expect(await eraseTenant(pool, A.tenant)).toBe("projects_left");
      expect(await archiveTenant(pool, A.tenant)).toBe(true);
      const archived = await findTenant(pool, A.tenant);
      expect(archived?.status).toBe("archived");
      expect(archived?.projects.every((p) => p.status === "archived")).toBe(true);
      expect((await findTenant(pool, B.tenant))?.status).toBe("active");

      await eraseProject(pool, A.project);
      await eraseProject(pool, A2.project);
      expect(await tenantAccountsToAnonymize(pool, A.tenant)).toBe(0);
      expect(await eraseTenant(pool, A.tenant)).toBe("deleted");
      expect(await eraseTenant(pool, A.tenant)).toBe("not_found");
      expect(await archiveTenant(pool, A.tenant)).toBe(false);
      expect(await findTenant(pool, B.tenant)).toBeDefined();
    } finally {
      await pool.end();
    }
  });
});

describe("anonymizeAccount", () => {
  test("renames, frees the email, revokes access and keeps the visits", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      const before = await findAccount(pool, "MEMBER.A@example.test");
      expect(before).toMatchObject({
        id: A.user,
        isPlatformAdmin: false,
        activeDevices: 1,
        activeSessions: 1,
        chatMessages: 1,
      });
      expect(before?.visits).toBeGreaterThan(0);
      expect(before?.memberships).toHaveLength(1);
      const outbox = await ownerQuery<{ n: number }>(
        ownerUrl,
        "SELECT count(*)::int AS n FROM rpt_outbox WHERE kind = 'member_changed'",
      );
      // ADR-0116 п. 12: the push token and settings of the device go too.
      await ownerQuery(
        ownerUrl,
        `UPDATE device SET push_token = 'fcm-a', push_platform = 'android', push_locale = 'ru',
                push_token_updated_at = now(), push_prefs = '{"tasks": false}'
          WHERE user_id = $1`,
        [A.user],
      );

      expect(await anonymizeAccount(pool, A.user)).toEqual({
        outcome: "anonymized",
        number: 1,
        name: "Former employee 1",
      });
      expect(await user(A.user)).toEqual({
        name: "Former employee 1",
        email: `former-employee-1@${ANONYMIZED_DOMAIN}`,
        password_hash: null,
        d: true,
      });
      expect(await findAccount(pool, "member.a@example.test")).toBeUndefined();
      const after = await findAccount(pool, `former-employee-1@${ANONYMIZED_DOMAIN}`);
      expect(after).toMatchObject({ activeDevices: 0, activeSessions: 0, visits: before?.visits });
      const copies = await ownerQuery(ownerUrl, "SELECT 1 FROM db_key_copy WHERE user_id = $1", [
        A.user,
      ]);
      expect(copies).toEqual([]);
      const push = await ownerQuery(
        ownerUrl,
        `SELECT push_token, push_platform, push_locale, push_token_updated_at, push_prefs
           FROM device WHERE user_id = $1`,
        [A.user],
      );
      expect(push).toEqual([
        {
          push_token: null,
          push_platform: null,
          push_locale: null,
          push_token_updated_at: null,
          push_prefs: {},
        },
      ]);
      const [events] = await ownerQuery<{ n: number }>(
        ownerUrl,
        "SELECT count(*)::int AS n FROM rpt_outbox WHERE kind = 'member_changed'",
      );
      expect(events?.n).toBe((outbox[0]?.n ?? 0) + 1);
      // The address is free: a new account can take it.
      await ownerQuery(
        ownerUrl,
        `INSERT INTO "user" (email, name) VALUES ('member.a@example.test', 'New')`,
      );

      expect(await anonymizeAccount(pool, A.user)).toEqual({ outcome: "already" });
      expect(await anonymizeAccount(pool, B.user)).toMatchObject({ number: 2 });
      expect(await anonymizeAccount(pool, ADMIN_USER)).toEqual({ outcome: "platform_admin" });
      expect(await anonymizeAccount(pool, "00000000-0000-4000-8000-000000000000")).toEqual({
        outcome: "not_found",
      });
    } finally {
      await pool.end();
    }
  });
});

describe("location log (task L.4, G-8)", () => {
  const points = async () =>
    (await ownerQuery<{ id: string }>(ownerUrl, "SELECT id FROM location_point ORDER BY id")).map(
      (r) => r.id,
    );

  test("anonymization deletes the points of the person in every project, others stay", async () => {
    // A point of member A in project A2, where they are not a member (any more).
    await ownerQuery(
      ownerUrl,
      `INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m,
                                   measured_at, clock_skew_ms)
       VALUES ('0a000000-0000-4000-8000-000000000199', $1, $2, $3, 'photo', 50.06, 19.94, 5,
               '2026-10-15 09:00+00', 0)`,
      [A2.tenant, A2.project, A.user],
    );
    const pool = createOwnerPool(ownerUrl);
    try {
      expect(await findAccount(pool, "member.a@example.test")).toMatchObject({
        locationPoints: 3,
      });
      expect(await findAccount(pool, "member.b@example.test")).toMatchObject({
        locationPoints: 1,
      });
      await anonymizeAccount(pool, A.user);
      expect(await points()).toEqual([
        "0a000000-0000-4000-8000-000000000193",
        "0b000000-0000-4000-8000-000000000191",
      ]);
      expect(await findAccount(pool, `former-employee-1@${ANONYMIZED_DOMAIN}`)).toMatchObject({
        locationPoints: 0,
      });

      // A batch of the phone that arrives after the anonymization (its access token lives up to
      // 15 minutes): the repeat deletes it; an account not anonymized is not touched.
      await ownerQuery(
        ownerUrl,
        `INSERT INTO location_point (id, tenant_id, project_id, user_id, source, lat, lon, accuracy_m,
                                     measured_at, clock_skew_ms)
         VALUES ('0a000000-0000-4000-8000-00000000019a', $1, $2, $3, 'day_map', 52.23, 21.01, 5,
                 '2026-10-16 10:00+00', 0)`,
        [A.tenant, A.project, A.user],
      );
      expect(await deleteLatePoints(pool, B.user)).toBe(0);
      expect(await deleteLatePoints(pool, A.user)).toBe(1);
      expect(await points()).toHaveLength(2);
    } finally {
      await pool.end();
    }
  });

  test("the export has the points of the person in the project only, by time", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      expect(await locationExport(pool, A.project, A.user)).toEqual([
        {
          id: "0a000000-0000-4000-8000-000000000191",
          measuredAt: new Date("2026-10-16T08:00:00Z"),
          source: "visit_start",
          lat: 52.2297,
          lon: 21.0122,
          accuracyM: 8.5,
          clockSkewMs: 1200,
          visitId: "0a000000-0000-4000-8000-000000000025",
          receivedAt: expect.any(Date),
        },
        {
          id: "0a000000-0000-4000-8000-000000000192",
          measuredAt: new Date("2026-10-16T08:40:00Z"),
          source: "day_map",
          lat: 52.2301,
          lon: 21.015,
          accuracyM: 15,
          clockSkewMs: 1200,
          visitId: null,
          receivedAt: expect.any(Date),
        },
      ]);
      expect(await locationExport(pool, A2.project, A.user)).toEqual([]);
      expect(await locationExport(pool, B.project, A.user)).toEqual([]);
      // Nothing changed.
      expect(await points()).toHaveLength(4);
    } finally {
      await pool.end();
    }
  });
});

describe("chatExport", () => {
  test("chats of the person and only their own messages with attachments, per project", async () => {
    const pool = createOwnerPool(ownerUrl);
    try {
      const member = await chatExport(pool, A.project, A.user);
      expect(member.chats).toEqual([
        {
          id: "0a000000-0000-4000-8000-000000000161",
          kind: "team",
          name: "Supervisor A",
          joinedAt: expect.any(Date),
          leftAt: null,
          readSeq: 2,
        },
      ]);
      expect(member.messages).toEqual([
        {
          id: "0a000000-0000-4000-8000-000000000165",
          chatId: "0a000000-0000-4000-8000-000000000161",
          seq: 2,
          createdAt: new Date("2026-10-16T09:05:00Z"),
          text: "Done, see the photo",
          replyToSeq: 1,
          entityKind: null,
          entityId: null,
          deletedAt: null,
          attachments: [
            {
              id: "0a000000-0000-4000-8000-000000000166",
              kind: "photo",
              fileName: "stand.jpg",
              contentType: "image/jpeg",
              sizeBytes: 180000,
              storageKey: `${A.project}/chat/0a000000-0000-4000-8000-000000000161/0a000000-0000-4000-8000-000000000166.jpg`,
              uploadedAt: new Date("2026-10-16T09:04:00Z"),
              deletedAt: null,
            },
          ],
        },
      ]);

      const supervisor = await chatExport(pool, A.project, SUPERVISOR_A);
      expect(supervisor.messages).toMatchObject([
        { seq: 1, replyToSeq: null, entityKind: "task", attachments: [] },
      ]);
      // Another project of the same client: nothing of project A.
      expect(await chatExport(pool, A2.project, A.user)).toEqual({ chats: [], messages: [] });
      expect(await chatExport(pool, B.project, A.user)).toEqual({ chats: [], messages: [] });
    } finally {
      await pool.end();
    }
  });
});
