// The articles of `docs/help/` with their texts (ADR-0084): Vite puts them into the bundle at build
// time, so the help works without the API. Imported only by the help page and the article view,
// both loaded lazily; the common chunk has `HELP_INDEX` of `help-content.ts`.
import { type HelpArticle, parseArticle } from "./help";
import { idOf } from "./help-content";

const FILES = import.meta.glob<string>(
  ["../../../../docs/help/*/*.md", "../../../../docs/help/faq.md"],
  { query: "?raw", import: "default", eager: true },
);

export const HELP_ARTICLES: readonly HelpArticle[] = Object.entries(FILES).map(([path, raw]) =>
  parseArticle(idOf(path), raw),
);
