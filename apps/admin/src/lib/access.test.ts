import { describe, expect, test } from "vitest";
import { IDS, platformAdmin, projectAdmin, user } from "@/testing/fake-api";
import { homePath, ownProjects, redirectFor } from "./access";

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
