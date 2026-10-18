import { sql } from "drizzle-orm";
import { afterAll, expect, inject, test } from "vitest";
import { migratedDatabase, ownerQuery, pgCode, withDatabase } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";

const db = await migratedDatabase({ seed: false });
const dropped: Error[] = [];
const app = createAppDatabase(
  { connectionString: db.appUrl, max: 1 },
  { onError: (err) => dropped.push(err) },
);
afterAll(() => app.close());

test("ping succeeds as sfa_app without any session context", async () => {
  await expect(app.ping()).resolves.toBeUndefined();
});

test("ping rejects when the server is unreachable", async () => {
  // Port 1 on localhost: nothing listens there, the connection is refused at once.
  const down = createAppDatabase({
    connectionString: "postgres://sfa_app:x@127.0.0.1:1/sfa",
    connectionTimeoutMillis: 2_000,
  });
  try {
    await expect(down.ping()).rejects.toThrow();
  } finally {
    await down.close();
  }
});

test("an idle connection killed by the server is reported, not a crash", async () => {
  await app.ping();
  // Superuser: only it may terminate backends of another role.
  const database = new URL(db.ownerUrl).pathname.slice(1);
  await ownerQuery(
    withDatabase(inject("pgUrl"), database),
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'sfa_app' AND datname = current_database()",
  );
  // Let the pool observe the termination of its idle connection.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(dropped.map((err) => pgCode(err))).toEqual(["57P01"]); // admin_shutdown
  await expect(app.ping()).resolves.toBeUndefined();
});

test("withContext runs with the isolation and access mode asked for", async () => {
  const ctx = { userId: "0a000000-0000-4000-8000-000000000003" };
  const show = (tx: Parameters<Parameters<typeof app.withContext>[1]>[0]) =>
    tx.execute<{ i: string; r: string }>(
      sql`SELECT current_setting('transaction_isolation') AS i, current_setting('transaction_read_only') AS r`,
    );
  const byDefault = await app.withContext(ctx, show);
  expect(byDefault.rows[0]).toEqual({ i: "read committed", r: "off" });
  const snapshot = await app.withContext(ctx, show, {
    isolationLevel: "repeatable read",
    accessMode: "read only",
  });
  expect(snapshot.rows[0]).toEqual({ i: "repeatable read", r: "on" });
});
