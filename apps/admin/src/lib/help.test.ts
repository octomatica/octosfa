import { describe, expect, test } from "vitest";
import { IDS, user } from "../testing/fake-api";
import {
  type HelpArticle,
  helpRoles,
  helpTree,
  plainText,
  searchArticles,
  visibleArticles,
} from "./help";
import { englishFiles, HELP_INDEX } from "./help-content";
import { HELP_ARTICLES, HELP_ARTICLES_RU } from "./help-texts";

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

describe("the articles parse", () => {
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

describe("helpTree", () => {
  const all = [
    article({ id: "faq", roles: ["observer", "project_admin"] }),
    article({ id: "assistant", roles: ["observer", "project_admin"], title: "AI assistant" }),
    article({ id: "observer/reports", roles: ["observer"], title: "Reports" }),
    article({ id: "project-admin/users", order: 20, title: "Users" }),
    article({ id: "project-admin/outlets", order: 10, title: "Outlets" }),
    article({ id: "platform-admin/clients", roles: ["platform_admin"] }),
  ];

  test("sections in tree order, by order inside; empty sections left out; common articles apart", () => {
    const tree = helpTree(visibleArticles(all, new Set(["project_admin", "observer"])));
    expect(tree.sections.map((s) => [s.title, s.articles.map((a) => a.title)])).toEqual([
      ["Project admin", ["Outlets", "Users"]],
      ["Client observer", ["Reports"]],
    ]);
    expect(tree.common.map((a) => a.id)).toEqual(["assistant"]);
    expect(tree.faq?.id).toBe("faq");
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
