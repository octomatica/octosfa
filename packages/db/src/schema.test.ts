// Foreign keys of the auth tables (ADR-0002): a device and a session belong to an account, a
// refresh token to a session and to the token it was issued for (ADR-0014). Reads drizzle's table
// config, which resolves the references.
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import { authSession, device, refreshToken } from "./schema.ts";

function references(table: PgTable) {
  return getTableConfig(table)
    .foreignKeys.map((fk) => {
      const ref = fk.reference();
      const target = getTableConfig(ref.foreignTable).name;
      return `${ref.columns.map((c) => c.name).join(",")} -> ${target}.${ref.foreignColumns.map((c) => c.name).join(",")}`;
    })
    .sort();
}

test("auth tables reference accounts, devices and sessions", () => {
  expect(references(device)).toEqual(["user_id -> user.id"]);
  expect(references(authSession)).toEqual(["device_id -> device.id", "user_id -> user.id"]);
  expect(references(refreshToken)).toEqual([
    "parent_id -> refresh_token.id",
    "session_id -> auth_session.id",
  ]);
});
