import { describe, expect, test } from "vitest";
import { setLanguagePreference } from "@/i18n/locale";
import { IDS, platformAdmin, projectAdmin, user } from "@/testing/fake-api";
import { canViewDayMap, type Role, showsOrdersItem } from "./access";
import { isSectionActive, projectSections } from "./project-nav";

/** The menu of a project with orders on (ADR-0136 п. 7); the day map off. */
const menu = (u: ReturnType<typeof user>) =>
  projectSections(
    u,
    IDS.project,
    undefined,
    false,
    showsOrdersItem(u, { id: IDS.project, orders_enabled: true }),
  ).map((g) => [g.label, g.sections.map((s) => s.label)]);
const member = (...roles: Role[]) =>
  user({
    memberships: roles.map((role) => ({ tenant_id: IDS.tenant, project_id: IDS.project, role })),
  });

describe("the side menu of a project by role (issue 322)", () => {
  test("Project admin and Platform admin: every section", () => {
    const all = [
      ["Overview", ["Home", "Reports"]],
      ["Field work", ["Visits", "Orders", "Tasks", "Rejected uploads"]],
      [
        "Setup",
        [
          "Visit plan",
          "Outlets",
          "Products",
          "Product lists",
          "Order directories",
          "Visit template",
          "Users",
          "Settings",
        ],
      ],
    ];
    expect(menu(projectAdmin())).toEqual(all);
    expect(menu(platformAdmin())).toEqual(all);
  });

  test("supervisor: the team's work and the visit template, nothing to set up", () => {
    expect(menu(member("supervisor"))).toEqual([
      ["Overview", ["Home", "Reports"]],
      ["Field work", ["Visits", "Orders", "Tasks", "Rejected uploads"]],
      ["Setup", ["Visit template"]],
    ]);
  });

  test("observer: home, reports and visits only (5.11)", () => {
    expect(menu(member("observer"))).toEqual([
      ["Overview", ["Home", "Reports"]],
      ["Field work", ["Visits", "Orders"]],
    ]);
  });

  test("an observer who is also a supervisor gets the supervisor's sections", () => {
    expect(menu(member("observer", "supervisor"))).toEqual(menu(member("supervisor")));
  });

  test("another project's member: nothing", () => {
    const other = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: "other", role: "project_admin" }],
    });
    expect(menu(other)).toEqual([]);
  });

  test("in Russian", () => {
    setLanguagePreference("ru");
    try {
      expect(menu(member("observer"))).toEqual([
        ["Обзор", ["Главная", "Отчёты"]],
        ["Работа в поле", ["Визиты", "Заказы"]],
      ]);
    } finally {
      setLanguagePreference("system");
    }
  });
});

describe("«Orders» (O.10, ADR-0136 п. 7)", () => {
  const on = { id: IDS.project, orders_enabled: true };
  const off = { id: IDS.project, orders_enabled: false };
  const field = (u: ReturnType<typeof user>, project?: typeof on) =>
    projectSections(u, IDS.project, undefined, false, showsOrdersItem(u, project))
      .find((g) => g.label === "Field work")
      ?.sections.map((s) => s.label);

  test("while orders are on, every role of the admin sees it after the visits", () => {
    expect(field(projectAdmin(), on)).toEqual(["Visits", "Orders", "Tasks", "Rejected uploads"]);
    expect(field(platformAdmin(), on)).toEqual(["Visits", "Orders", "Tasks", "Rejected uploads"]);
    expect(field(member("supervisor"), on)).toEqual([
      "Visits",
      "Orders",
      "Tasks",
      "Rejected uploads",
    ]);
    expect(field(member("observer"), on)).toEqual(["Visits", "Orders"]);
  });

  test("while they are off or the project is not loaded yet, no role sees it", () => {
    for (const u of [projectAdmin(), platformAdmin(), member("supervisor"), member("observer")]) {
      expect(field(u, off)).not.toContain("Orders");
      expect(field(u)).not.toContain("Orders");
    }
  });

  test("a field worker or another project's member never sees it", () => {
    expect(showsOrdersItem(member("field_worker"), on)).toBe(false);
    const other = user({
      memberships: [{ tenant_id: IDS.tenant, project_id: "other", role: "project_admin" }],
    });
    expect(showsOrdersItem(other, on)).toBe(false);
  });
});

describe("«Day map» (L.6, В3, В6)", () => {
  const on = { id: IDS.project, location_log_enabled: true };
  const off = { id: IDS.project, location_log_enabled: false };
  const field = (u: ReturnType<typeof user>, project: typeof on) =>
    projectSections(u, IDS.project, undefined, canViewDayMap(u, project), true)
      .find((g) => g.label === "Field work")
      ?.sections.map((s) => s.label);

  test("the Project admin and a supervisor see it while the log is on, after the rejected uploads", () => {
    expect(field(projectAdmin(), on)).toEqual([
      "Visits",
      "Orders",
      "Tasks",
      "Rejected uploads",
      "Day map",
    ]);
    expect(field(member("supervisor"), on)).toEqual([
      "Visits",
      "Orders",
      "Tasks",
      "Rejected uploads",
      "Day map",
    ]);
    expect(field(projectAdmin(), off)).toEqual(["Visits", "Orders", "Tasks", "Rejected uploads"]);
    expect(canViewDayMap(projectAdmin(), undefined)).toBe(false);
  });

  test("the observer and Platform admin never see it", () => {
    expect(canViewDayMap(member("observer"), on)).toBe(false);
    expect(canViewDayMap(platformAdmin(), on)).toBe(false);
  });
});

describe("the open section", () => {
  const section = (to: string) => {
    const found = projectSections(projectAdmin(), IDS.project)
      .flatMap((g) => g.sections)
      .find((s) => s.to === to);
    if (!found) throw new Error(`no section ${to}`);
    return found;
  };

  test("a section is open on its screen and the screens under it", () => {
    const visits = section("/projects/$projectId/visits");
    expect(isSectionActive(visits, "/projects/$projectId/visits")).toBe(true);
    expect(isSectionActive(visits, "/projects/$projectId/visits/$visitId")).toBe(true);
    expect(isSectionActive(visits, "/projects/$projectId/rejections")).toBe(false);
  });

  test("the home page is open only on itself", () => {
    const home = section("/projects/$projectId");
    expect(isSectionActive(home, "/projects/$projectId")).toBe(true);
    expect(isSectionActive(home, "/projects/$projectId/visits")).toBe(false);
  });

  test("the visit template is open in the builder too", () => {
    const template = section("/projects/$projectId/template");
    expect(isSectionActive(template, "/projects/$projectId/builder")).toBe(true);
  });

  test("products are not open on product lists", () => {
    const products = section("/projects/$projectId/products");
    expect(isSectionActive(products, "/projects/$projectId/product-lists")).toBe(false);
  });
});
