// An article of the admin help (ADR-0084): Markdown from `docs/help/` with a frontmatter of
// title, roles, routes and order. The admin builds the articles into its bundle, the API puts them
// into the requests of the assistant (ADR-0122 п. 4): both read them here.

/** Who an article is for: the Platform admin and the admin roles of a project. */
export type HelpRole = "platform_admin" | "project_admin" | "supervisor" | "observer";

export const HELP_ROLES: readonly HelpRole[] = [
  "platform_admin",
  "project_admin",
  "supervisor",
  "observer",
];

/** Folders of `docs/help/` in the order of the tree; the common articles are items of their own. */
export const HELP_SECTION_DIRS = [
  "platform-admin",
  "project-admin",
  "supervisor",
  "observer",
] as const;

export type HelpSectionDir = (typeof HELP_SECTION_DIRS)[number];

export const FAQ_ID = "faq";

/** The article about the assistant of the admin (#144), for every role. */
export const ASSISTANT_ID = "assistant";

/** Articles of `docs/help/` outside the sections, for every role: items of the tree after them. */
export const COMMON_ARTICLE_IDS: readonly string[] = [ASSISTANT_ID, FAQ_ID];

export interface HelpArticle {
  /** Path in `docs/help/` without `.md`: `project-admin/outlets`, `faq`, `assistant`. */
  id: string;
  /** Folder of the section; `undefined` — a common article (the FAQ, the assistant). */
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
 * The frontmatter of an article file with its `---` lines; no frontmatter — the whole text, so
 * that `parseArticle` fails with the name of the file.
 */
export function frontmatterOf(raw: string): string {
  return /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(raw)?.[0] ?? raw;
}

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
  if (
    section === undefined
      ? !COMMON_ARTICLE_IDS.includes(id)
      : !(HELP_SECTION_DIRS as readonly string[]).includes(section)
  )
    fail("not in a section folder and not a common article");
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

/** A membership of the user, as the admin session and the API token both have it. */
export interface HelpMembership {
  projectId: string;
  role: string;
}

/**
 * The help roles of a user: in a project — the roles there (S7-9: an observer does not read the
 * articles of a Project admin); outside — all their admin roles. Platform admin — everywhere.
 * Memberships of other roles (a field worker) give none.
 */
export function helpRoles(
  isPlatformAdmin: boolean,
  memberships: readonly HelpMembership[],
  projectId?: string,
): Set<HelpRole> {
  const roles = new Set<HelpRole>();
  if (isPlatformAdmin) roles.add("platform_admin");
  for (const m of memberships)
    if (
      m.role !== "platform_admin" &&
      (HELP_ROLES as readonly string[]).includes(m.role) &&
      (projectId === undefined || m.projectId === projectId)
    )
      roles.add(m.role as HelpRole);
  return roles;
}

/** Articles for these roles, in the order of the tree: sections, then the common articles. */
export function visibleArticles(
  articles: readonly HelpArticle[],
  roles: ReadonlySet<HelpRole>,
): HelpArticle[] {
  const rank = (a: HelpArticle) => {
    const i = (HELP_SECTION_DIRS as readonly (string | undefined)[]).indexOf(a.section);
    return i === -1 ? HELP_SECTION_DIRS.length : i;
  };
  return articles
    .filter((a) => a.roles.some((r) => roles.has(r)))
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order || a.title.localeCompare(b.title));
}

/** The article of a screen for «?»: the first visible one naming its route (`match.fullPath`). */
export function articleForRoute(
  visible: readonly HelpArticle[],
  route: string,
): HelpArticle | undefined {
  return visible.find((a) => a.routes.includes(route));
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
