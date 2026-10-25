import { describe, expect, test } from "vitest";
import { type HelpRole, ROUTE_ROLES, screenPath } from "./index.ts";

const P = "11111111-1111-4111-8111-111111111111";
const roles = (...r: HelpRole[]) => new Set(r);

describe("screenPath", () => {
  test("a project screen open to the role: its address in the project", () => {
    expect(
      screenPath("/projects/$projectId/outlets", roles("project_admin"), { projectId: P }),
    ).toBe(`/projects/${P}/outlets`);
  });

  test("a screen without parameters", () => {
    expect(screenPath("/app-versions", roles("observer"), {})).toBe("/app-versions");
  });

  test("closed to every role of the user: none (A-4)", () => {
    expect(
      screenPath("/projects/$projectId/builder", roles("observer"), { projectId: P }),
    ).toBeUndefined();
    expect(screenPath("/tenants", roles("project_admin", "supervisor"), {})).toBeUndefined();
  });

  test("a parameter the assistant does not know: none", () => {
    expect(
      screenPath("/projects/$projectId/outlets/$outletId", roles("project_admin"), {
        projectId: P,
      }),
    ).toBeUndefined();
    expect(screenPath("/projects/$projectId/outlets", roles("project_admin"), {})).toBeUndefined();
  });

  test("not a screen of the admin: none", () => {
    expect(screenPath("/help", roles("platform_admin"), {})).toBeUndefined();
    expect(screenPath("/projects/$projectId/nowhere", roles("platform_admin"), {})).toBeUndefined();
  });

  test("a parameter is encoded", () => {
    expect(screenPath("/projects/$projectId", roles("observer"), { projectId: "a/b" })).toBe(
      "/projects/a%2Fb",
    );
  });

  test("every screen is open to someone", () => {
    for (const [route, open] of Object.entries(ROUTE_ROLES))
      expect(open.length, route).toBeGreaterThan(0);
  });
});
