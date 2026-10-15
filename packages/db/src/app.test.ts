import { afterAll, expect, inject, test } from "vitest";
import { migratedDatabase, ownerQuery, withDatabase } from "../test/db.ts";
import { createAppDatabase } from "./app.ts";

const db = await migratedDatabase({ seed: false });
const app = createAppDatabase({ connectionString: db.appUrl, max: 1 });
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

test("an idle connection killed by the server does not crash the process", async () => {
  await app.ping();
  // Superuser: only it may terminate backends of another role.
  const database = new URL(db.ownerUrl).pathname.slice(1);
  await ownerQuery(
    withDatabase(inject("pgUrl"), database),
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE usename = 'sfa_app' AND datname = current_database()",
  );
  // Let the pool observe the termination of its idle connection.
  await new Promise((resolve) => setTimeout(resolve, 200));
  await expect(app.ping()).resolves.toBeUndefined();
});
