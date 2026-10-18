// Foreign keys. Auth tables (ADR-0002): a device and a session belong to an account, a refresh
// token to a session and to the token it was issued for (ADR-0014). Slice 1 tables (task 1.3): a
// row refers to its parent through tenant_id and project_id. Reads drizzle's table config, which
// resolves the references.
import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { expect, test } from "vitest";
import {
  answer,
  assignment,
  authSession,
  configVersion,
  device,
  outlet,
  outletAttribute,
  photo,
  refreshToken,
  visit,
} from "./schema.ts";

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

test("slice 1 tables reference rows of their own project", () => {
  expect(references(outlet)).toEqual(["tenant_id,project_id -> project.tenant_id,id"]);
  expect(references(outletAttribute)).toEqual(["tenant_id,project_id -> project.tenant_id,id"]);
  expect(references(assignment)).toEqual([
    "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id",
    "user_id -> user.id",
  ]);
  expect(references(configVersion)).toEqual([
    "published_by -> user.id",
    "tenant_id,project_id -> project.tenant_id,id",
  ]);
  expect(references(visit)).toEqual([
    "tenant_id,project_id,config_version -> config_version.tenant_id,project_id,version",
    "tenant_id,project_id,outlet_id -> outlet.tenant_id,project_id,id",
    "user_id -> user.id",
  ]);
  for (const table of [answer, photo]) {
    expect(references(table)).toEqual([
      "tenant_id,project_id,visit_id,local_date -> visit.tenant_id,project_id,id,local_date",
    ]);
  }
});
