// Help and FAQ of the admin (task 7.11, ADR-0084): Markdown articles from `docs/help/`, built into
// the bundle. Here — the format of an article, who sees it, the article of a screen and the search;
// the index comes from `help-content.ts`, the texts from `help-texts.ts`.
import { t } from "@/i18n";
import { ADMIN_ROLES } from "./access";
import type { SessionUser } from "./session";

/** Who an article is for: the Platform admin and the admin roles of a project. */
export type HelpRole = "platform_admin" | "project_admin" | "supervisor" | "observer";

export const HELP_ROLES: readonly HelpRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
  "observer",
];

/** Sections of the tree in their order: a folder of `docs/help/` each; FAQ is its own item. */
export const HELP_SECTIONS = [
  {
    dir: "platform-admin",
    get title() {
      return t().help.sections["platform-admin"];
    },
  },
  {
    dir: "project-admin",
    get title() {
      return t().help.sections["project-admin"];
    },
  },
  {
    dir: "supervisor",
    get title() {
      return t().help.sections.supervisor;
    },
  },
  {
    dir: "observer",
    get title() {
      return t().help.sections.observer;
    },
  },
] as const;

export const FAQ_ID = "faq";

export interface HelpArticle {
  /** Path in `docs/help/` without `.md`: `project-admin/outlets`, `faq`. */
  id: string;
  /** Folder of the section; `undefined` — the FAQ. */
  section: string | undefined;
  title: string;
  roles: HelpRole[];
  /** Admin routes this article is about (`/projects/$projectId/outlets`), for «?». */
  routes: string[];
  /** Position in the section, ascending. */
  order: number;
  /** The Markdown text after the frontmatter. */
  body: string;
}

const KEYS = ["title", "roles", "routes", "order"] as const;

/**
 * An article from its file text: a frontmatter of `key: value` lines (lists as `[a, b]`) between
 * `---` lines, then Markdown. Throws on anything else, so a broken article fails the tests and the
 * build, never a reader; the error names `file`, its path in `docs/help/`.
 */
export function parseArticle(id: string, raw: string, file = `${id}.md`): HelpArticle {
  const fail = (why: string): never => {
    throw new Error(`docs/help/${file}: ${why}`);
  };
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!match) return fail("no frontmatter between --- lines");
  const [, head = "", body = ""] = match;
  const fields = new Map<string, string>();
  for (const line of head.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const pair = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (!pair) return fail(`not a "key: value" line: ${line}`);
    const [, key = "", value = ""] = pair;
    if (!(KEYS as readonly string[]).includes(key)) return fail(`unknown key "${key}"`);
    if (fields.has(key)) return fail(`"${key}" twice`);
    fields.set(key, value.trim());
  }
  const list = (key: string): string[] => {
    const value = fields.get(key);
    if (value === undefined) return [];
    const items = /^\[(.*)\]$/.exec(value);
    if (!items) return fail(`"${key}" is not a [list]`);
    return (items[1] ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
  };

  const title = fields.get("title") ?? "";
  if (title === "") fail("no title");
  const roles = list("roles");
  if (roles.length === 0) fail("no roles");
  for (const role of roles)
    if (!(HELP_ROLES as readonly string[]).includes(role)) fail(`unknown role "${role}"`);
  const routes = list("routes");
  for (const route of routes) if (!route.startsWith("/")) fail(`route "${route}" is not a path`);
  const orderText = fields.get("order") ?? "0";
  if (!/^\d+$/.test(orderText)) fail(`order "${orderText}" is not a whole number`);

  const slash = id.indexOf("/");
  const section = slash === -1 ? undefined : id.slice(0, slash);
  if (section === undefined ? id !== FAQ_ID : !HELP_SECTIONS.some((s) => s.dir === section))
    fail("not in a section folder and not the FAQ");
  if (section !== undefined && id.indexOf("/", slash + 1) !== -1) fail("nested folder");

  return {
    id,
    section,
    title,
    roles: roles as HelpRole[],
    routes,
    order: Number(orderText),
    body: body.trim(),
  };
}

/**
 * The help roles of the user: in a project — the roles there (S7-9: an observer does not read the
 * articles of a Project admin); outside — all their admin roles. Platform admin — everywhere.
 */
export function helpRoles(user: SessionUser | undefined, projectId?: string): Set<HelpRole> {
  const roles = new Set<HelpRole>();
  if (!user) return roles;
  if (user.is_platform_admin) roles.add("platform_admin");
  for (const m of user.memberships)
    if (ADMIN_ROLES.includes(m.role) && (projectId === undefined || m.project_id === projectId))
      roles.add(m.role as HelpRole);
  return roles;
}

/** Articles for these roles, in the order of the tree: sections, then the FAQ. */
export function visibleArticles(
  articles: readonly HelpArticle[],
  roles: ReadonlySet<HelpRole>,
): HelpArticle[] {
  const rank = (a: HelpArticle) => {
    const i = HELP_SECTIONS.findIndex((s) => s.dir === a.section);
    return i === -1 ? HELP_SECTIONS.length : i;
  };
  return articles
    .filter((a) => a.roles.some((r) => roles.has(r)))
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order || a.title.localeCompare(b.title));
}

/** The tree of the help page: sections with articles, empty ones left out, the FAQ apart. */
export function helpTree(visible: readonly HelpArticle[]) {
  return {
    sections: HELP_SECTIONS.map((s) => ({
      ...s,
      articles: visible.filter((a) => a.section === s.dir),
    })).filter((s) => s.articles.length > 0),
    faq: visible.find((a) => a.id === FAQ_ID),
  };
}

/** The article of a screen for «?»: the first visible one naming its route (`match.fullPath`). */
export function articleForRoute(
  visible: readonly HelpArticle[],
  route: string,
): HelpArticle | undefined {
  return visible.find((a) => a.routes.includes(route));
}

/** The text of Markdown without its marks, for the search. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n/g, "")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*_`>|~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export interface HelpHit {
  article: HelpArticle;
  /** Text around the first word found in the body; empty if only the title matched. */
  snippet: string;
}

/**
 * Articles with every word of the query as the start of a word of their title or text: «outl
 * import» finds «Import outlets». Title matches rank first. ≤ 100 articles (Г6) — no index needed.
 */
export function searchArticles(visible: readonly HelpArticle[], query: string): HelpHit[] {
  const terms = words(query);
  if (terms.length === 0) return [];
  const scored: { hit: HelpHit; score: number }[] = [];
  for (const article of visible) {
    const text = plainText(article.body);
    const titleWords = words(article.title);
    const bodyWords = words(text);
    let score = 0;
    let found = true;
    for (const term of terms) {
      const inTitle = titleWords.filter((w) => w.startsWith(term)).length;
      const inBody = bodyWords.filter((w) => w.startsWith(term)).length;
      if (inTitle + inBody === 0) {
        found = false;
        break;
      }
      score += inTitle * 10 + inBody;
    }
    if (found) scored.push({ hit: { article, snippet: snippet(text, terms) }, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || a.hit.article.title.localeCompare(b.hit.article.title))
    .map((s) => s.hit);
}

const SNIPPET_AROUND = 60;

function snippet(text: string, terms: readonly string[]): string {
  const lower = text.toLowerCase();
  let at = -1;
  for (const term of terms) {
    const re = new RegExp(`(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u");
    const m = re.exec(lower);
    if (m) {
      at = m.index + (m[1]?.length ?? 0);
      break;
    }
  }
  if (at === -1) return "";
  const start = Math.max(0, at - SNIPPET_AROUND);
  const end = Math.min(text.length, at + SNIPPET_AROUND);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/**
 * Where a link of an article leads: another article (`../faq.md`, `outlets.md#import`) — its id;
 * anything else (`https://…`, `#part`) — `undefined`, the link stays as written.
 */
export function linkedArticle(fromId: string, href: string): string | undefined {
  if (/^[a-z]+:/i.test(href) || href.startsWith("/") || href.startsWith("#")) return undefined;
  const path = href.split("#")[0] ?? "";
  if (!path.endsWith(".md")) return undefined;
  const parts = fromId.split("/").slice(0, -1);
  for (const part of path.slice(0, -".md".length).split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}
