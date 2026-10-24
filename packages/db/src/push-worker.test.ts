// What the push worker gets from migration 0043 (task P.3, ADR-0116 п. 3–5, ADR-0117): ids of
// projects with push events without a context, NOTIFY on push_outbox, the tokens of members of the
// project of the context, and clearing of tokens FCM refused or the app stopped saving.
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, test } from "vitest";
import { A, A2, B, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";
import type { SessionContext } from "./context.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const app = createAppDatabase({ connectionString: db.appUrl, max: 3 });
const platform = createPlatformDatabase(db.platformUrl);
afterAll(async () => {
  await app.close();
  await platform.close();
});

const q = <R extends Record<string, unknown> = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
) => ownerQuery<R>(db.ownerUrl, text, params);
const ctx = (p: { tenant: string; project: string }): SessionContext => ({
  tenantId: p.tenant,
  projectId: p.project,
});
const run = <R extends Record<string, unknown>>(
  context: SessionContext,
  statement: ReturnType<typeof sql>,
) => app.withContext(context, async (tx) => (await tx.execute<R>(statement)).rows);
const enqueue = (p: { tenant: string; project: string }, user: string) =>
  q(
    `INSERT INTO push_outbox (tenant_id, project_id, kind, recipients) VALUES ($1, $2, 'sync', $3)`,
    [p.tenant, p.project, [user]],
  );
const tick = () => new Promise((resolve) => setTimeout(resolve, 300));

/** Device of member A in gate/seed.sql, with a live mobile session. */
const DEVICE_A = "0a000000-0000-4000-8000-000000000005";
const setToken = (device: string, token: string | null, age = "0 s") =>
  q(
    `UPDATE device SET push_token = $2,
            push_platform = CASE WHEN $2::text IS NULL THEN NULL ELSE 'android'::app_platform END,
            push_locale = CASE WHEN $2::text IS NULL THEN NULL ELSE 'ru' END,
            push_token_updated_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() - $3::interval END
      WHERE id = $1`,
    [device, token, age],
  );
const devices = (context: SessionContext, users: string[]) =>
  run<{ device_id: string; token: string }>(
    context,
    sql`SELECT device_id, user_id, token, platform, locale, prefs FROM push_devices(${`{${users.join(",")}}`}::uuid[])`,
  );

beforeEach(async () => {
  await q("DELETE FROM push_outbox");
  await q("UPDATE device SET revoked_at = NULL, push_prefs = '{}'");
  await q(`UPDATE "user" SET deactivated_at = NULL WHERE id = $1`, [A.user]);
  await q("UPDATE auth_session SET revoked_at = NULL");
  await setToken(DEVICE_A, "token-a");
});

describe("push_outbox_pending_projects", () => {
  test("ids of projects with push events, oldest first, without a context", async () => {
    await enqueue(B, B.user);
    await enqueue(A, A.user);
    await enqueue(B, B.user);
    const rows = await run({}, sql`SELECT * FROM push_outbox_pending_projects(10)`);
    expect(rows).toEqual([
      { tenant_id: B.tenant, project_id: B.project },
      { tenant_id: A.tenant, project_id: A.project },
    ]);
    expect(await run({}, sql`SELECT * FROM push_outbox_pending_projects(1)`)).toHaveLength(1);
    // The table itself stays hidden without a context.
    expect(await run({}, sql`SELECT id FROM push_outbox`)).toEqual([]);
  });

  test("only sfa_app may call the functions", async () => {
    for (const statement of [
      sql`SELECT * FROM push_outbox_pending_projects(10)`,
      sql`SELECT * FROM push_devices(ARRAY[${A.user}]::uuid[])`,
      sql`SELECT push_token_unregistered(${DEVICE_A}, 'token-a')`,
      sql`SELECT push_tokens_expire(60)`,
    ]) {
      expect(await rejectionCode(platform.transaction((tx) => tx.execute(statement)))).toBe(
        "42501",
      );
    }
  });
});

describe("NOTIFY push_outbox", () => {
  test("a committed event wakes the listener, a rolled back one does not", async () => {
    let notified = 0;
    const listener = await app.listen("push_outbox", { onNotify: () => notified++ });
    try {
      await app
        .withContext(ctx(A), async (tx) => {
          await tx.execute(
            sql`INSERT INTO push_outbox (tenant_id, project_id, kind, recipients)
                VALUES (${A.tenant}, ${A.project}, 'sync', ARRAY[${A.user}]::uuid[])`,
          );
          throw new Error("rollback");
        })
        .catch(() => {});
      await tick();
      expect(notified).toBe(0);
      await enqueue(A, A.user);
      await tick();
      expect(notified).toBe(1);
    } finally {
      await listener.close();
    }
  });
});

describe("push_devices", () => {
  test("the token, platform, language and settings of a member's device", async () => {
    await q(`UPDATE device SET push_prefs = '{"tasks": false}' WHERE id = $1`, [DEVICE_A]);
    expect(await devices(ctx(A), [A.user])).toEqual([
      {
        device_id: DEVICE_A,
        user_id: A.user,
        token: "token-a",
        platform: "android",
        locale: "ru",
        prefs: { tasks: false },
      },
    ]);
  });

  test("nothing without a context, in another project or for a non-member", async () => {
    expect(await devices({}, [A.user])).toEqual([]);
    // Member A is not a member of A2 (same tenant) nor of B.
    expect(await devices(ctx(A2), [A.user])).toEqual([]);
    expect(await devices(ctx(B), [A.user])).toEqual([]);
  });

  test("no token, a revoked device, a revoked session, a deactivated user: nothing", async () => {
    const none = async () => expect(await devices(ctx(A), [A.user])).toEqual([]);
    await setToken(DEVICE_A, null);
    await none();
    await setToken(DEVICE_A, "token-a");
    await q("UPDATE device SET revoked_at = now() WHERE id = $1", [DEVICE_A]);
    await none();
    await q("UPDATE device SET revoked_at = NULL WHERE id = $1", [DEVICE_A]);
    await q("UPDATE auth_session SET revoked_at = now() WHERE device_id = $1", [DEVICE_A]);
    await none();
    await q("UPDATE auth_session SET revoked_at = NULL WHERE device_id = $1", [DEVICE_A]);
    await q(`UPDATE "user" SET deactivated_at = now() WHERE id = $1`, [A.user]);
    await none();
  });
});

describe("push_token_unregistered", () => {
  test("clears the token it was sent, keeps the settings; a newer token stays", async () => {
    await q(`UPDATE device SET push_prefs = '{"tasks": false}' WHERE id = $1`, [DEVICE_A]);
    const clear = (token: string) =>
      run<{ cleared: boolean }>(
        {},
        sql`SELECT push_token_unregistered(${DEVICE_A}, ${token}) AS cleared`,
      );
    expect(await clear("token-old")).toEqual([{ cleared: false }]);
    expect((await q("SELECT push_token FROM device WHERE id = $1", [DEVICE_A]))[0]).toEqual({
      push_token: "token-a",
    });
    expect(await clear("token-a")).toEqual([{ cleared: true }]);
    const [row] = await q(
      "SELECT push_token, push_platform, push_locale, push_token_updated_at, push_prefs FROM device WHERE id = $1",
      [DEVICE_A],
    );
    expect(row).toEqual({
      push_token: null,
      push_platform: null,
      push_locale: null,
      push_token_updated_at: null,
      push_prefs: { tasks: false },
    });
  });
});

describe("push_tokens_expire", () => {
  test("clears tokens not saved for the given days and counts them", async () => {
    const expire = () =>
      run<{ n: number }>({}, sql`SELECT push_tokens_expire(60) AS n`).then((r) => r[0]?.n);
    await setToken(DEVICE_A, "token-a", "59 days");
    expect(await expire()).toBe(0);
    await setToken(DEVICE_A, "token-a", "61 days");
    expect(await expire()).toBe(1);
    expect((await q("SELECT push_token FROM device WHERE id = $1", [DEVICE_A]))[0]).toEqual({
      push_token: null,
    });
  });
});
