import { describe, expect, test } from "vitest";
import { IDS, user } from "../testing/fake-api";
import {
  articleForRoute,
  type HelpArticle,
  helpRoles,
  helpTree,
  linkedArticle,
  parseArticle,
  plainText,
  searchArticles,
  visibleArticles,
} from "./help";
import { englishFiles, HELP_INDEX } from "./help-content";
import { HELP_ARTICLES, HELP_ARTICLES_RU } from "./help-texts";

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

describe("the articles of docs/help", () => {
  test("englishFiles drops the Russian pairs", () => {
    expect(
      englishFiles({ "a/x.md": 1, "a/x.ru.md": 2, "faq.md": 3, "faq.ru.md": 4 }).map(([p]) => p),
    ).toEqual(["a/x.md", "faq.md"]);
  });

  test.each([
    ["index", HELP_INDEX],
    ["English texts", HELP_ARTICLES],
    ["Russian texts", HELP_ARTICLES_RU],
  ])("%s: every article once (the tree showed each twice)", (_, articles) => {
    const ids = articles.map((a) => a.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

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

  test.each(["field-worker/a", "a", "observer/deep/a"])(
    "%s is not a place for an article",
    (id) => {
      expect(() => parseArticle(id, front("title: A\nroles: [observer]"))).toThrow(
        /section folder|nested/,
      );
    },
  );

  test("every article of docs/help parses", () => {
    expect(HELP_ARTICLES.length).toBeGreaterThan(0);
    expect(HELP_ARTICLES.map((a) => a.id)).toContain("faq");
  });

  test("the index has every article with its frontmatter and no text", () => {
    expect(HELP_INDEX).toEqual(HELP_ARTICLES.map((a) => ({ ...a, body: "" })));
  });
});

describe("helpRoles", () => {
  const member = (project_id: string, role: "project_admin" | "observer" | "field_worker") => ({
    tenant_id: IDS.tenant,
    project_id,
    role,
  });

  test("signed out: none", () => {
    expect(helpRoles(undefined).size).toBe(0);
  });

  test("Platform admin: platform_admin plus own memberships", () => {
    expect([...helpRoles(user({ is_platform_admin: true }))]).toEqual(["platform_admin"]);
  });

  test("outside a project: every admin role, never field_worker", () => {
    const u = user({
      memberships: [
        member(IDS.project, "project_admin"),
        member(IDS.otherProject, "observer"),
        member(IDS.otherProject, "field_worker"),
      ],
    });
    expect([...helpRoles(u)].sort()).toEqual(["observer", "project_admin"]);
  });

  test("in a project: only the roles there (S7-9)", () => {
    const u = user({
      memberships: [member(IDS.project, "project_admin"), member(IDS.otherProject, "observer")],
    });
    expect([...helpRoles(u, IDS.otherProject)]).toEqual(["observer"]);
  });
});

describe("visibleArticles and helpTree", () => {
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

  test("sections in tree order, by order inside; empty sections left out; FAQ apart", () => {
    const tree = helpTree(visibleArticles(all, new Set(["project_admin", "observer"])));
    expect(tree.sections.map((s) => [s.title, s.articles.map((a) => a.title)])).toEqual([
      ["Project admin", ["Outlets", "Users"]],
      ["Client observer", ["Reports"]],
    ]);
    expect(tree.faq?.id).toBe("faq");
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

describe("search", () => {
  const visible = [
    article({
      id: "project-admin/outlets",
      title: "Outlets",
      body: "## Import\n\nChoose the **file** and select [Import](faq.md).",
    }),
    article({ id: "project-admin/products", title: "SKU", body: "Import SKU and outlets lists." }),
    article({ id: "faq", title: "Questions", body: "How to sign in? Ask your admin." }),
  ];
  const ids = (q: string) => searchArticles(visible, q).map((h) => h.article.id);

  test("finds an article by a word of its text", () => {
    expect(ids("sign")).toEqual(["faq"]);
  });

  test("a word start, any case; every word must match", () => {
    expect(ids("IMPO")).toEqual(["project-admin/outlets", "project-admin/products"]);
    expect(ids("import file")).toEqual(["project-admin/outlets"]);
    expect(ids("import nothing")).toEqual([]);
  });

  test("a title match ranks first", () => {
    expect(ids("outlets")).toEqual(["project-admin/outlets", "project-admin/products"]);
  });

  test("empty query or marks only: nothing", () => {
    expect(ids("")).toEqual([]);
    expect(ids(" ** ")).toEqual([]);
  });

  test("a snippet around the word, without Markdown", () => {
    const [hit] = searchArticles(visible, "file");
    expect(hit?.snippet).toBe("Import Choose the file and select Import.");
    expect(searchArticles(visible, "sku")[0]?.snippet).toBe("Import SKU and outlets lists.");
  });

  test("a long text is cut around the word", () => {
    const long = article({ id: "faq", body: `${"a ".repeat(80)}needle ${"b ".repeat(80)}` });
    const [hit] = searchArticles([long], "needle");
    expect(hit?.snippet.startsWith("…")).toBe(true);
    expect(hit?.snippet.endsWith("…")).toBe(true);
    expect(hit?.snippet).toContain("needle");
  });

  test("only the title matched: no snippet", () => {
    expect(searchArticles(visible, "questions")[0]?.snippet).toBe("");
  });
});

describe("plainText", () => {
  test("drops marks, keeps link and image texts", () => {
    expect(plainText("# A\n\n```sh\ncode\n```\n![pic](x.png) [B](c.md) `d` > e")).toBe(
      "A code pic B d e",
    );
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
