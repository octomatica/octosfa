// Releases of the mobile app (task 7.6, ADR-0069 п. 7, 15): the version shape, one build per
// version, at most one minimum and only on a released version, the release day of a released one,
// no deletion. Visibility to sfa_app and the grant list are covered table by table in
// isolation.test.ts and platform.test.ts.
import { sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { migratedDatabase, ownerQuery, rejectionCode } from "../test/db.ts";
import { createPlatformDatabase } from "./platform.ts";

const db = await migratedDatabase();
const platform = createPlatformDatabase(db.platformUrl);
afterAll(() => platform.close());

/** Rows of gate/seed.sql: 1.0.0 (build 40) released and the minimum, 1.1.0 (build 45) testing. */
const SEED = { minimum: "0c000000-0000-4000-8000-000000000001" };

const run = (statement: ReturnType<typeof sql>) =>
  platform.transaction((tx) => tx.execute(statement));

function insert(
  version: string,
  build: number,
  o: { status?: string; releasedAt?: string | null; min?: boolean; platforms?: string } = {},
) {
  return run(sql`INSERT INTO app_release (version, build, platforms, status, released_at, min_supported)
    VALUES (${version}, ${build}, ${o.platforms ?? "{android,ios}"}::app_platform[],
      ${o.status ?? "testing"}::app_release_status, ${o.releasedAt ?? null}::date, ${o.min ?? false})`);
}

describe("app_release", () => {
  test("a version is MAJOR.MINOR.PATCH without a build, a suffix or leading zeros", async () => {
    for (const version of [
      "1.2",
      "1.2.3+4",
      "1.2.3-beta",
      "v1.2.3",
      "12345.0.0",
      "01.2.0",
      "1.02.0",
    ]) {
      expect(await rejectionCode(insert(version, 900))).toBe("23514");
    }
    await insert("2.10.0", 900);
  });

  test("versions and builds are unique", async () => {
    expect(await rejectionCode(insert("1.0.0", 901))).toBe("23505");
    expect(await rejectionCode(insert("9.9.9", 40))).toBe("23505");
  });

  test("one or two platforms, a positive build", async () => {
    expect(await rejectionCode(insert("3.0.0", 902, { platforms: "{}" }))).toBe("23514");
    expect(await rejectionCode(insert("3.0.0", 0))).toBe("23514");
  });

  test("a released version has its release day", async () => {
    expect(await rejectionCode(insert("3.1.0", 903, { status: "released" }))).toBe("23514");
    await insert("3.1.0", 903, { status: "released", releasedAt: "2026-10-22" });
  });

  test("the minimum is one released version", async () => {
    const testing = insert("3.2.0", 904, { min: true });
    expect(await rejectionCode(testing)).toBe("23514");
    const second = insert("3.2.0", 904, {
      status: "released",
      releasedAt: "2026-10-22",
      min: true,
    });
    expect(await rejectionCode(second)).toBe("23505");
    const withdraw = run(
      sql`UPDATE app_release SET status = 'withdrawn' WHERE id = ${SEED.minimum}`,
    );
    expect(await rejectionCode(withdraw)).toBe("23514");
  });

  test("sfa_platform edits the form fields, never the id; rows are not deleted", async () => {
    await run(sql`UPDATE app_release SET notes = '- Fixes', updated_at = now()
      WHERE id = ${SEED.minimum}`);
    const id = run(sql`UPDATE app_release SET id = gen_random_uuid() WHERE id = ${SEED.minimum}`);
    expect(await rejectionCode(id)).toBe("42501");
    const del = run(sql`DELETE FROM app_release WHERE id = ${SEED.minimum}`);
    expect(await rejectionCode(del)).toBe("42501");
    const rows = await ownerQuery(db.ownerUrl, "SELECT notes FROM app_release WHERE id = $1", [
      SEED.minimum,
    ]);
    expect(rows).toEqual([{ notes: "- Fixes" }]);
  });
});
