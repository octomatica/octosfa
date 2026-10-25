import { describe, expect, test } from "vitest";
import {
  articleForRoute,
  frontmatterOf,
  type HelpArticle,
  helpRoles,
  linkedArticle,
  parseArticle,
  visibleArticles,
} from "./index.ts";

const front = (lines: string, body = "Text.") => `---\n${lines}\n---\n\n${body}\n`;

function article(overrides: Partial<HelpArticle> & Pick<HelpArticle, "id">): HelpArticle {
  return {
    section: overrides.id.includes("/") ? overrides.id.split("/")[0] : undefined,
    title: overrides.id,
    roles: ["project_admin"],
    routes: [],
    order: 0,
    body: "",
    ...overrides,
  };
}

describe("parseArticle", () => {
  test("reads the frontmatter and the body", () => {
    const a = parseArticle(
      "project-admin/outlets",
      front(
        "title: Outlets\nroles: [platform_admin, project_admin]\nroutes: [/projects/$projectId/outlets]\norder: 10",
        "## Import\n\nSome text.",
      ),
    );
    expect(a).toEqual({
      id: "project-admin/outlets",
      section: "project-admin",
      title: "Outlets",
      roles: ["platform_admin", "project_admin"],
      routes: ["/projects/$projectId/outlets"],
      order: 10,
      body: "## Import\n\nSome text.",
    });
  });

  test("routes and order are optional; the FAQ has no section; CRLF is fine", () => {
    const a = parseArticle("faq", "---\r\ntitle: FAQ\r\nroles: [observer]\r\n---\r\nQ?");
    expect(a).toMatchObject({ section: undefined, routes: [], order: 0, body: "Q?" });
  });

  test("the assistant is a common article too, with no section", () => {
    expect(parseArticle("assistant", front("title: A\nroles: [observer]")).section).toBeUndefined();
  });

  test("an empty list item is dropped", () => {
    expect(parseArticle("faq", front("title: A\nroles: [observer, ]")).roles).toEqual(["observer"]);
  });

  test.each([
    ["no frontmatter", "Just text", /no frontmatter/],
    ["no title", front("roles: [observer]"), /no title/],
    ["no roles", front("title: A"), /no roles/],
    ["empty roles", front("title: A\nroles: []"), /no roles/],
    ["unknown role", front("title: A\nroles: [field_worker]"), /unknown role "field_worker"/],
    ["unknown key", front("title: A\nroles: [observer]\nroute: /x"), /unknown key "route"/],
    ["key twice", front("title: A\ntitle: B\nroles: [observer]"), /"title" twice/],
    ["not a list", front("title: A\nroles: observer"), /"roles" is not a \[list\]/],
    ["not a line", front("title: A\nroles: [observer]\n- x"), /not a "key: value" line/],
    ["route not a path", front("title: A\nroles: [observer]\nroutes: [visits]"), /not a path/],
    ["bad order", front("title: A\nroles: [observer]\norder: first"), /not a whole number/],
  ])("%s: an error naming the file", (_, raw, why) => {
    expect(() => parseArticle("observer/a", raw)).toThrow(why);
    expect(() => parseArticle("observer/a", raw)).toThrow("docs/help/observer/a.md");
  });

  test("the error names the file given", () => {
    expect(() => parseArticle("observer/a", "x", "observer/a.ru.md")).toThrow(
      "docs/help/observer/a.ru.md",
    );
  });

  test.each(["field-worker/a", "a", "observer/deep/a"])(
    "%s is not a place for an article",
    (id) => {
      expect(() => parseArticle(id, front("title: A\nroles: [observer]"))).toThrow(
        /section folder|nested/,
      );
    },
  );
});

describe("frontmatterOf", () => {
  test("the frontmatter with its lines, without the text", () => {
    expect(frontmatterOf(front("title: A\nroles: [observer]", "Body"))).toBe(
      "---\ntitle: A\nroles: [observer]\n---\n",
    );
  });

  test("no frontmatter: the whole text", () => {
    expect(frontmatterOf("Just text")).toBe("Just text");
  });
});

describe("helpRoles", () => {
  const P = "11111111-1111-4111-8111-111111111111";
  const Q = "22222222-2222-4222-8222-222222222222";

  test("nobody: none", () => {
    expect(helpRoles(false, []).size).toBe(0);
  });

  test("Platform admin: platform_admin plus own memberships", () => {
    expect([...helpRoles(true, [])]).toEqual(["platform_admin"]);
    expect([...helpRoles(true, [{ projectId: P, role: "observer" }], P)]).toEqual([
      "platform_admin",
      "observer",
    ]);
  });

  test("outside a project: every admin role, never field_worker", () => {
    const roles = helpRoles(false, [
      { projectId: P, role: "project_admin" },
      { projectId: Q, role: "observer" },
      { projectId: Q, role: "field_worker" },
      { projectId: Q, role: "platform_admin" },
    ]);
    expect([...roles].sort()).toEqual(["observer", "project_admin"]);
  });

  test("in a project: only the roles there (S7-9)", () => {
    const roles = helpRoles(
      false,
      [
        { projectId: P, role: "project_admin" },
        { projectId: Q, role: "observer" },
      ],
      Q,
    );
    expect([...roles]).toEqual(["observer"]);
  });
});

describe("visibleArticles", () => {
  const all = [
    article({ id: "faq", roles: ["observer", "project_admin"] }),
    article({ id: "observer/reports", roles: ["observer"], title: "Reports" }),
    article({ id: "project-admin/users", order: 20, title: "Users" }),
    article({ id: "project-admin/outlets", order: 10, title: "Outlets" }),
    article({ id: "platform-admin/clients", roles: ["platform_admin"] }),
  ];

  test("an observer does not see the articles of a Project admin", () => {
    expect(visibleArticles(all, new Set(["observer"])).map((a) => a.id)).toEqual([
      "observer/reports",
      "faq",
    ]);
  });

  test("sections in tree order, by order inside, the FAQ last", () => {
    expect(visibleArticles(all, new Set(["project_admin", "observer"])).map((a) => a.id)).toEqual([
      "project-admin/outlets",
      "project-admin/users",
      "observer/reports",
      "faq",
    ]);
  });

  test("the same order: by title", () => {
    const same = [
      article({ id: "project-admin/b", title: "B" }),
      article({ id: "project-admin/a", title: "A" }),
    ];
    expect(visibleArticles(same, new Set(["project_admin"])).map((a) => a.title)).toEqual([
      "A",
      "B",
    ]);
  });
});

describe("articleForRoute", () => {
  const visible = [
    article({ id: "project-admin/outlets", routes: ["/projects/$projectId/outlets"] }),
    article({ id: "project-admin/more", routes: ["/projects/$projectId/outlets"] }),
  ];
  test("the first article naming the route", () => {
    expect(articleForRoute(visible, "/projects/$projectId/outlets")?.id).toBe(
      "project-admin/outlets",
    );
  });
  test("none for a route without articles", () => {
    expect(articleForRoute(visible, "/projects/$projectId/visits")).toBeUndefined();
  });
});

describe("linkedArticle", () => {
  test.each([
    ["project-admin/outlets", "../faq.md", "faq"],
    ["project-admin/outlets", "users.md#import", "project-admin/users"],
    ["project-admin/outlets", "./users.md", "project-admin/users"],
    ["faq", "project-admin/outlets.md", "project-admin/outlets"],
    ["faq", "https://example.com/a.md", undefined],
    ["faq", "/help", undefined],
    ["faq", "#signing-in", undefined],
    ["faq", "mailto:a@example.com", undefined],
    ["faq", "picture.png", undefined],
  ])("%s → %s: %s", (from, href, id) => {
    expect(linkedArticle(from, href)).toBe(id);
  });
});
