// Help and FAQ of the admin (task 7.11, ADR-0084): Markdown articles from `docs/help/`, built into
// the bundle. The format of an article, its roles and the article of a screen are in `@sfa/help`
// (shared with the assistant of the API, ADR-0122 п. 4); here — the titles of the sections, the
// roles of the session, the tree and the search. The index comes from `help-content.ts`, the texts
// from `help-texts.ts`.
import {
  FAQ_ID,
  HELP_SECTION_DIRS,
  type HelpArticle,
  type HelpRole,
  helpRoles as sharedHelpRoles,
} from "@sfa/help";
import { t } from "@/i18n";
import { ADMIN_ROLES } from "./access";
import type { SessionUser } from "./session";

export {
  articleForRoute,
  FAQ_ID,
  HELP_ROLES,
  type HelpArticle,
  type HelpRole,
  linkedArticle,
  parseArticle,
  visibleArticles,
} from "@sfa/help";

/** Sections of the tree in their order: a folder of `docs/help/` each; FAQ is its own item. */
export const HELP_SECTIONS = HELP_SECTION_DIRS.map((dir) => ({
  dir,
  get title() {
    return t().help.sections[dir];
  },
}));

/**
 * The help roles of the user: in a project — the roles there (S7-9: an observer does not read the
 * articles of a Project admin); outside — all their admin roles. Platform admin — everywhere.
 */
export function helpRoles(user: SessionUser | undefined, projectId?: string): Set<HelpRole> {
  if (!user) return new Set();
  const memberships = user.memberships
    .filter((m) => ADMIN_ROLES.includes(m.role))
    .map((m) => ({ projectId: m.project_id, role: m.role }));
  return sharedHelpRoles(user.is_platform_admin, memberships, projectId);
}

/**
 * The tree of the help page: sections with articles, empty ones left out; the common articles (the
 * assistant) and the FAQ apart, the FAQ last.
 */
export function helpTree(visible: readonly HelpArticle[]) {
  return {
    sections: HELP_SECTIONS.map((s) => ({
      ...s,
      articles: visible.filter((a) => a.section === s.dir),
    })).filter((s) => s.articles.length > 0),
    common: visible.filter((a) => a.section === undefined && a.id !== FAQ_ID),
    faq: visible.find((a) => a.id === FAQ_ID),
  };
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
