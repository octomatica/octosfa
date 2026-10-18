// Unit: who may do what with tenants and projects (task 0.10).
import { describe, expect, test } from "vitest";
import type { CurrentUser, Membership, MembershipRole } from "../auth/index.ts";
import { projectAccess } from "./access.ts";
import { isUniqueViolation } from "./service.ts";

const A = "0a000000-0000-4000-8000-000000000001";
const B = "0b000000-0000-4000-8000-000000000001";
const P1 = "0a000000-0000-4000-8000-000000000002";
const P2 = "0a000000-0000-4000-8000-000000000003";
const PB = "0b000000-0000-4000-8000-000000000002";

function user(memberships: Membership[], isPlatformAdmin = false): CurrentUser {
  return { id: "u", sessionId: "s", app: "admin", isPlatformAdmin, memberships };
}
const member = (tenantId: string, projectId: string, role: MembershipRole): Membership => ({
  tenantId,
  projectId,
  role,
});

describe("Platform admin", () => {
  const admin = user([], true);
  test("manages tenants and sees every project of any tenant", () => {
    expect(projectAccess.canManageTenants(admin)).toBe(true);
    expect(projectAccess.projectsOf(admin, A)).toEqual({ tenantId: A });
    expect(projectAccess.projectsOf(admin, B)).toEqual({ tenantId: B });
  });
  test("has no membership tenant: the project's tenant is looked up by the service", () => {
    expect(projectAccess.tenantOfProject(admin, P1)).toBeUndefined();
  });
});

describe.each(["project_admin", "observer", "supervisor"] as const)("%s", (role) => {
  const u = user([member(A, P1, role), member(B, PB, role)]);
  test("does not manage tenants", () => {
    expect(projectAccess.canManageTenants(u)).toBe(false);
  });
  test("sees only the projects of its memberships, per tenant", () => {
    expect(projectAccess.projectsOf(u, A)).toEqual({ tenantId: A, ids: [P1] });
    expect(projectAccess.projectsOf(u, B)).toEqual({ tenantId: B, ids: [PB] });
    expect(projectAccess.projectsOf(u, "0c000000-0000-4000-8000-000000000001")).toBeUndefined();
  });
  test("opens a project of its membership in that project's tenant, nothing else", () => {
    expect(projectAccess.tenantOfProject(u, P1)).toBe(A);
    expect(projectAccess.tenantOfProject(u, PB)).toBe(B);
    expect(projectAccess.tenantOfProject(u, P2)).toBeUndefined();
  });
  test("has its role in a project of its membership only", () => {
    expect(projectAccess.roleInProject(u, P1)).toEqual({ tenantId: A, role });
    expect(projectAccess.roleInProject(u, P2)).toBeUndefined();
  });
});

test("a field worker sees no project in the admin API", () => {
  const u = user([member(A, P1, "field_worker")]);
  expect(projectAccess.projectsOf(u, A)).toBeUndefined();
  expect(projectAccess.tenantOfProject(u, P1)).toBeUndefined();
  expect(projectAccess.roleInProject(u, P1)).toBeUndefined();
});

test("isUniqueViolation finds the Postgres error in the cause chain", () => {
  const pgError = Object.assign(new Error("duplicate key"), {
    code: "23505",
    constraint: "tenant_name_unique",
  });
  expect(isUniqueViolation(pgError, "tenant_name_unique")).toBe(true);
  expect(
    isUniqueViolation(new Error("query failed", { cause: pgError }), "tenant_name_unique"),
  ).toBe(true);
  expect(isUniqueViolation(pgError, "project_tenant_name_unique")).toBe(false);
  expect(isUniqueViolation(new Error("other"), "tenant_name_unique")).toBe(false);
  expect(isUniqueViolation("not an error", "tenant_name_unique")).toBe(false);
});
