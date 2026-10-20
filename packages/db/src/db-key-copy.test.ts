// Copies of local database keys (task 3.9, ADR-0042): one copy per database and user, fixed sizes
// of the encrypted key, and what sfa_platform may change. Visibility to sfa_app and the grant list
// are covered table by table in isolation.test.ts and platform.test.ts.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { A, ADMIN_USER, migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => platform.close());

/** Rows of gate/seed.sql. */
const SEED = {
  copy: "0a000000-0000-4000-8000-000000000041",
  dbId: "0a000000-0000-4000-8000-000000000042",
  device: "0a000000-0000-4000-8000-000000000005",
};

const run = (statement: ReturnType<typeof sql>) =>
  platform.transaction((tx) => tx.execute(statement));

const bytes = (n: number) => sql`decode(repeat('ab', ${n}::int), 'hex')`;

function insert(dbId: string, userId: string, nonce = 12, ciphertext = 48) {
  return run(sql`INSERT INTO db_key_copy (db_id, user_id, device_id, nonce, ciphertext)
    VALUES (${dbId}, ${userId}, ${SEED.device}, ${bytes(nonce)}, ${bytes(ciphertext)})`);
}

describe("db_key_copy", () => {
  test("one copy per database and user; another user of the same database has their own", async () => {
    expect(await rejectionCode(insert(SEED.dbId, A.user))).toBe("23505");
    await insert(SEED.dbId, ADMIN_USER);
    const rows = await ownerQuery(db.ownerUrl, "SELECT 1 FROM db_key_copy WHERE db_id = $1", [
      SEED.dbId,
    ]);
    expect(rows).toHaveLength(2);
  });

  test("the nonce is 12 bytes and the ciphertext 48 (key and GCM tag)", async () => {
    const dbId = "0a000000-0000-4000-8000-0000000000a1";
    expect(await rejectionCode(insert(dbId, A.user, 16, 48))).toBe("23514");
    expect(await rejectionCode(insert(dbId, A.user, 12, 32))).toBe("23514");
  });

  test("sfa_platform re-saves the content, device and seen_at, never the database or the user", async () => {
    await run(sql`UPDATE db_key_copy SET nonce = ${bytes(12)}, ciphertext = ${bytes(48)},
      device_id = ${SEED.device}, seen_at = now(), updated_at = now() WHERE id = ${SEED.copy}`);
    for (const column of ["db_id", "user_id"]) {
      const update = run(
        sql`UPDATE db_key_copy SET ${sql.identifier(column)} = gen_random_uuid() WHERE id = ${SEED.copy}`,
      );
      expect(await rejectionCode(update)).toBe("42501");
    }
  });

  test("sfa_platform deletes copies", async () => {
    await run(sql`DELETE FROM db_key_copy WHERE id = ${SEED.copy}`);
    const rows = await ownerQuery(db.ownerUrl, "SELECT 1 FROM db_key_copy WHERE id = $1", [
      SEED.copy,
    ]);
    expect(rows).toHaveLength(0);
  });
});
