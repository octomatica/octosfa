// Who configures the outlets of a project (task 1.5): rules only, no database.
import { expect, test } from "vitest";
import type { CurrentUser, MembershipRole } from "../auth/index.ts";
import { catalogAccess } from "./access.ts";

const P = "0a000000-0000-4000-8000-000000000002";
const T = "0a000000-0000-4000-8000-000000000001";

const user = (roles: MembershipRole[], isPlatformAdmin = false): CurrentUser => ({
  id: "0c000000-0000-4000-8000-000000000001",
  sessionId: "0d000000-0000-4000-8000-000000000001",
  app: "admin",
  isPlatformAdmin,
  memberships: roles.map((role) => ({ tenantId: T, projectId: P, role })),
});

test("Platform admin: any project, tenant looked up by id", () => {
  expect(catalogAccess.configure(user([], true), P)).toBe("platform");
});

test("Project admin of the project: its tenant", () => {
  expect(catalogAccess.configure(user(["project_admin"]), P)).toEqual({ tenantId: T });
});

test.each<MembershipRole>(["observer", "supervisor"])("%s sees the project: forbidden", (role) => {
  expect(catalogAccess.configure(user([role]), P)).toBe("forbidden");
});

test("field worker or another project: not visible", () => {
  expect(catalogAccess.configure(user(["field_worker"]), P)).toBeUndefined();
  expect(
    catalogAccess.configure(user(["project_admin"]), "0a000000-0000-4000-8000-000000000099"),
  ).toBeUndefined();
});
