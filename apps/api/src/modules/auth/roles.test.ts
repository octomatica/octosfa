// Role → app matrix (ADR-0002, S0-U9).
import { expect, test } from "vitest";
import { type App, canSignIn, type MembershipRole, mobileProject } from "./roles.ts";

const member = (role: MembershipRole, projectId = "p1") => ({ tenantId: "t1", projectId, role });

test.each<[string, boolean, MembershipRole[], Record<App, boolean>]>([
  ["Platform admin", true, [], { mobile: false, admin: true }],
  ["Project admin", false, ["project_admin"], { mobile: false, admin: true }],
  ["observer", false, ["observer"], { mobile: false, admin: true }],
  ["supervisor", false, ["supervisor"], { mobile: true, admin: true }],
  ["field worker", false, ["field_worker"], { mobile: true, admin: false }],
  ["no role", false, [], { mobile: false, admin: false }],
])("%s", (_, isPlatformAdmin, roles, expected) => {
  const user = { isPlatformAdmin, memberships: roles.map((r) => member(r)) };
  expect({ mobile: canSignIn("mobile", user), admin: canSignIn("admin", user) }).toEqual(expected);
});

test("mobile project: the one field worker or supervisor membership", () => {
  expect(mobileProject([member("observer", "p0"), member("field_worker", "p1")])?.projectId).toBe(
    "p1",
  );
  expect(mobileProject([member("supervisor", "p2")])?.projectId).toBe("p2");
  expect(mobileProject([member("observer")])).toBeUndefined();
  expect(mobileProject([member("field_worker", "p1"), member("supervisor", "p2")])).toBeUndefined();
});
