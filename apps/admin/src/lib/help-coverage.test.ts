// «An article together with the feature» (ADR-0084 п. 5): every route of the admin has an article
// for every role it is open to. A new route fails here until it gets its roles and an article.
import { QueryClient } from "@tanstack/react-query";
import { describe, expect, test } from "vitest";
import { createAppRouter } from "../router";
import { FakeServer, fakeApi } from "../testing/fake-api";
import { articleForRoute, type HelpRole, linkedArticle, visibleArticles } from "./help";
import { HELP_ARTICLES, HELP_ARTICLES_RU } from "./help-texts";

const ALL: HelpRole[] = ["platform_admin", "project_admin", "supervisor", "observer"];
const PROJECT_TEAM: HelpRole[] = ["platform_admin", "project_admin", "supervisor"];
const PROJECT_SETUP: HelpRole[] = ["platform_admin", "project_admin"];

/**
 * Who each route is open to (`lib/access.ts`, the links of `projects-table.tsx`). Not screens:
 * `/login`, `/` (a redirect) and `/help` itself.
 */
const ROUTE_ROLES: Record<string, HelpRole[]> = {
  "/tenants": ["platform_admin"],
  "/tenants/$tenantId": ["platform_admin"],
  "/access-log": ["platform_admin"],
  "/app-versions": ["platform_admin", "project_admin", "observer"],
  "/projects": ["project_admin", "supervisor", "observer"],
  "/projects/$projectId": ALL,
  "/projects/$projectId/outlets": PROJECT_SETUP,
  "/projects/$projectId/outlets/new": PROJECT_SETUP,
  "/projects/$projectId/outlets/$outletId": PROJECT_SETUP,
  "/projects/$projectId/products": PROJECT_SETUP,
  "/projects/$projectId/product-lists": PROJECT_SETUP,
  "/projects/$projectId/settings": PROJECT_SETUP,
  "/projects/$projectId/plan": PROJECT_SETUP,
  "/projects/$projectId/users": PROJECT_SETUP,
  "/projects/$projectId/users/$userId": PROJECT_SETUP,
  "/projects/$projectId/tasks": PROJECT_TEAM,
  "/projects/$projectId/tasks/new": PROJECT_TEAM,
  "/projects/$projectId/tasks/$taskId": PROJECT_TEAM,
  "/projects/$projectId/chats": ["project_admin", "supervisor"],
  "/projects/$projectId/template": PROJECT_TEAM,
  "/projects/$projectId/builder": PROJECT_SETUP,
  "/projects/$projectId/visits": ALL,
  "/projects/$projectId/visits/$visitId": ALL,
  "/projects/$projectId/rejections": PROJECT_TEAM,
  "/projects/$projectId/reports": ALL,
  "/projects/$projectId/reports/$reportId": ALL,
};
const NOT_SCREENS = ["/login", "/", "/help"];

const routes = Object.keys(
  createAppRouter({ api: fakeApi(new FakeServer()), queryClient: new QueryClient() }).routesByPath,
);
const hasArticle = (route: string, role: HelpRole) =>
  articleForRoute(visibleArticles(HELP_ARTICLES, new Set([role])), route) !== undefined;

describe("help coverage", () => {
  test("every route of the router has its roles here, and only routes of the router", () => {
    expect(routes.filter((r) => !NOT_SCREENS.includes(r)).sort()).toEqual(
      Object.keys(ROUTE_ROLES).sort(),
    );
  });

  test.each(
    Object.entries(ROUTE_ROLES).flatMap(([route, roles]) => roles.map((role) => [route, role])),
  )("%s has an article for %s", (route, role) => {
    expect(hasArticle(route, role as HelpRole)).toBe(true);
  });

  test("an article names routes of the router, open to one of its roles", () => {
    for (const article of HELP_ARTICLES)
      for (const route of article.routes) {
        expect(routes, `${article.id}: ${route}`).toContain(route);
        const open = ROUTE_ROLES[route] ?? ALL;
        expect(
          article.roles.some((r) => open.includes(r)),
          `${article.id}: ${route}`,
        ).toBe(true);
      }
  });

  test("links between articles lead to articles", () => {
    const ids = new Set(HELP_ARTICLES.map((a) => a.id));
    for (const article of HELP_ARTICLES)
      for (const [, href = ""] of article.body.matchAll(/\]\(([^)\s]+)\)/g)) {
        const id = linkedArticle(article.id, href);
        if (id !== undefined) expect(ids, `${article.id}: ${href}`).toContain(id);
      }
  });

  test("a link between articles leads to an article every reader of the link can see", () => {
    const byId = new Map(HELP_ARTICLES.map((a) => [a.id, a]));
    for (const article of HELP_ARTICLES)
      for (const [, href = ""] of article.body.matchAll(/\]\(([^)\s]+)\)/g)) {
        const target = byId.get(linkedArticle(article.id, href) ?? "");
        if (target === undefined) continue;
        for (const role of article.roles)
          expect(target.roles, `${article.id} → ${target.id} for ${role}`).toContain(role);
      }
  });

  test("the FAQ is there for every role", () => {
    for (const role of ALL)
      expect(visibleArticles(HELP_ARTICLES, new Set([role])).map((a) => a.id)).toContain("faq");
  });

  // ADR-0094 п. 10: «an article together with the feature» means both languages.
  test("every article has its Russian pair with the same roles, routes and order", () => {
    const ru = new Map(HELP_ARTICLES_RU.map((a) => [a.id, a]));
    for (const article of HELP_ARTICLES) {
      const pair = ru.get(article.id);
      expect(pair, `docs/help/${article.id}.ru.md`).toBeDefined();
      expect(
        { roles: pair?.roles, routes: pair?.routes, order: pair?.order },
        `docs/help/${article.id}.ru.md`,
      ).toEqual({ roles: article.roles, routes: article.routes, order: article.order });
    }
    expect(HELP_ARTICLES_RU.map((a) => a.id).sort()).toEqual(HELP_ARTICLES.map((a) => a.id).sort());
  });

  test("a Russian article links to the same articles as its English one", () => {
    const linked = (article: { id: string; body: string }) =>
      [...article.body.matchAll(/\]\(([^)\s]+)\)/g)]
        .map(([, href = ""]) => linkedArticle(article.id, href))
        .filter((id) => id !== undefined)
        .sort();
    const en = new Map(HELP_ARTICLES.map((a) => [a.id, a]));
    for (const article of HELP_ARTICLES_RU) {
      const source = en.get(article.id);
      if (source) expect(linked(article), article.id).toEqual(linked(source));
    }
  });
});
