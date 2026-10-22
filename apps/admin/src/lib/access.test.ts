import { describe, expect, test } from "vitest";
import { IDS, platformAdmin, projectAdmin, user } from "@/testing/fake-api";
import {
  canManagePlan,
  canViewTeamWork,
  canViewVisits,
  homePath,
  isObserver,
  listPath,
  ownProjects,
  redirectFor,
  staffNamesHidden,
} from "./access";

describe("redirectFor: route guard by role", () => {
  const admin = platformAdmin();
  const member = projectAdmin();

  test.each([
    ["guest", undefined, undefined],
    ["guest", admin, "/tenants"],
    ["guest", member, "/projects"],
    ["signed_in", undefined, "/login"],
    ["signed_in", admin, undefined],
    ["signed_in", member, undefined],
    ["platform_admin", undefined, "/login"],
    ["platform_admin", admin, undefined],
    ["platform_admin", member, "/projects"],
  ] as const)("%s route, user %#: %s", (area, u, expected) => {
    expect(redirectFor(area, u)).toBe(expected);
  });

  test("home: clients for a Platform admin, own projects for anyone else", () => {
    expect(homePath(admin)).toBe("/tenants");
    expect(homePath(member)).toBe("/projects");
  });

  test("home: an observer of one project lands on its home page (S5-1)", () => {
    const observer = (...projects: string[]) =>
      user({
        memberships: projects.map((p) => ({
          tenant_id: IDS.tenant,
          project_id: p,
          role: "observer" as const,
        })),
      });
    expect(homePath(observer(IDS.project))).toBe(`/projects/${IDS.project}`);
    expect(redirectFor("guest", observer(IDS.project))).toBe(`/projects/${IDS.project}`);
    expect(homePath(observer(IDS.project, IDS.otherProject))).toBe("/projects");
    // «← Projects» leads to the list, not back to the home page.
    expect(listPath(observer(IDS.project))).toBe("/projects");
    expect(listPath(admin)).toBe("/tenants");
  });
});

describe("ownProjects", () => {
  test("one entry per project with all admin roles; field-worker memberships are left out", () => {
    const u = user({
      memberships: [
        { tenant_id: IDS.tenant, project_id: IDS.project, role: "observer" },
        { tenant_id: IDS.tenant, project_id: IDS.project, role: "supervisor" },
        { tenant_id: IDS.tenant, project_id: IDS.otherProject, role: "field_worker" },
      ],
    });
    expect(ownProjects(u)).toEqual([
      { projectId: IDS.project, tenantId: IDS.tenant, roles: ["observer", "supervisor"] },
    ]);
  });

  test("a Platform admin without memberships has no own projects", () => {
    expect(ownProjects(platformAdmin())).toEqual([]);
  });
});

describe("canViewVisits (task 1.11)", () => {
  const as = (role: "project_admin" | "observer" | "supervisor" | "field_worker") =>
    user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role }] });

  test("Platform admin, Project admin, supervisor (4.5) and observer (5.11) of the project", () => {
    expect(canViewVisits(platformAdmin(), IDS.otherProject)).toBe(true);
    expect(canViewVisits(as("project_admin"), IDS.project)).toBe(true);
    expect(canViewVisits(as("observer"), IDS.project)).toBe(true);
    expect(canViewVisits(as("supervisor"), IDS.project)).toBe(true);
    expect(canViewVisits(as("supervisor"), IDS.otherProject)).toBe(false);
    expect(canViewVisits(as("field_worker"), IDS.project)).toBe(false);
    expect(canViewVisits(as("project_admin"), IDS.otherProject)).toBe(false);
  });
});

describe("the client observer (task 5.11, ADR-0074)", () => {
  const as = (...roles: ("project_admin" | "observer" | "supervisor")[]) =>
    user({
      memberships: roles.map((role) => ({ tenant_id: IDS.tenant, project_id: IDS.project, role })),
    });

  test("the agency's own work is not theirs", () => {
    expect(canViewTeamWork(as("observer"), IDS.project)).toBe(false);
    expect(canViewTeamWork(as("supervisor"), IDS.project)).toBe(true);
    expect(canViewTeamWork(as("project_admin"), IDS.project)).toBe(true);
    expect(canViewTeamWork(platformAdmin(), IDS.project)).toBe(true);
  });

  test("names are hidden only from an observer of a project that hides them", () => {
    const hidden = { id: IDS.project, hide_staff_names: true };
    expect(isObserver(as("observer"), IDS.project)).toBe(true);
    expect(isObserver(as("observer", "supervisor"), IDS.project)).toBe(false);
    expect(staffNamesHidden(as("observer"), hidden)).toBe(true);
    expect(staffNamesHidden(as("observer"), { ...hidden, hide_staff_names: false })).toBe(false);
    expect(staffNamesHidden(as("project_admin"), hidden)).toBe(false);
    expect(staffNamesHidden(platformAdmin(), hidden)).toBe(false);
    expect(staffNamesHidden(undefined, hidden)).toBe(false);
    expect(staffNamesHidden(as("observer"), undefined)).toBe(false);
  });
});

describe("canManagePlan (task 3.2)", () => {
  const as = (role: "project_admin" | "observer" | "supervisor" | "field_worker") =>
    user({ memberships: [{ tenant_id: IDS.tenant, project_id: IDS.project, role }] });

  test("Platform admin and Project admin of the project only", () => {
    expect(canManagePlan(platformAdmin(), IDS.otherProject)).toBe(true);
    expect(canManagePlan(as("project_admin"), IDS.project)).toBe(true);
    expect(canManagePlan(as("observer"), IDS.project)).toBe(false);
    expect(canManagePlan(as("supervisor"), IDS.project)).toBe(false);
    expect(canManagePlan(as("field_worker"), IDS.project)).toBe(false);
    expect(canManagePlan(as("project_admin"), IDS.otherProject)).toBe(false);
  });
});
