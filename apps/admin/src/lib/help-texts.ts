// The articles of `docs/help/` with their texts (ADR-0084): Vite puts them into the bundle at build
// time, so the help works without the API. Imported only by the help page and the article view,
// both loaded lazily; the common chunk has `HELP_INDEX` of `help-content.ts`. Every article has a
// Russian pair `<name>.ru.md` (ADR-0094 п. 10); the reader gets the one of the interface language.
import type { Locale } from "@/i18n/locale";
import { type HelpArticle, parseArticle } from "./help";
import { englishFiles, fileOf, idOf } from "./help-content";

const FILES = import.meta.glob<string>(
  [
    "../../../../docs/help/*/*.md",
    "../../../../docs/help/faq.md",
    "../../../../docs/help/assistant.md",
  ],
  { query: "?raw", import: "default", eager: true },
);

const RU_FILES = import.meta.glob<string>(
  [
    "../../../../docs/help/*/*.ru.md",
    "../../../../docs/help/faq.ru.md",
    "../../../../docs/help/assistant.ru.md",
  ],
  { query: "?raw", import: "default", eager: true },
);

const parse = (files: [string, string][]) =>
  files.map(([path, raw]) => parseArticle(idOf(path), raw, fileOf(path)));

/** The English articles: the source, and the set of articles every language has. */
export const HELP_ARTICLES: readonly HelpArticle[] = parse(englishFiles(FILES));

/** The Russian pairs as they are in `docs/help/`, for the tests of the pairs. */
export const HELP_ARTICLES_RU: readonly HelpArticle[] = parse(Object.entries(RU_FILES));

const ruById = new Map(HELP_ARTICLES_RU.map((a) => [a.id, a]));
const RU: readonly HelpArticle[] = HELP_ARTICLES.map((a) => ruById.get(a.id) ?? a);

/** The articles in [locale]; an article without its pair stays English (the tests forbid that). */
export const helpArticles = (locale: Locale): readonly HelpArticle[] =>
  locale === "ru" ? RU : HELP_ARTICLES;
