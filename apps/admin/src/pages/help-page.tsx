import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { SearchInput } from "@/components/search-input";
import { HelpArticleView } from "@/features/help-article";
import { t } from "@/i18n";
import { useLanguage } from "@/i18n/locale";
import { useApi } from "@/lib/api-context";
import { helpRoles, helpTree, searchArticles, visibleArticles } from "@/lib/help";
import { helpArticles } from "@/lib/help-texts";
import { PageTitle } from "./app-layout";

/**
 * Help and FAQ (task 7.11, issue 258): search on top, the tree of the user's sections on the left, the
 * article on the right; the FAQ is an item of the tree. `?article=` — the open article.
 */
export function HelpPage() {
  const api = useApi();
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  const { article: articleId } = useSearch({ from: "/app/help" });
  const navigate = useNavigate({ from: "/help" });
  const [query, setQuery] = useState("");
  const { locale } = useLanguage();
  const visible = visibleArticles(helpArticles(locale), helpRoles(user));
  const tree = helpTree(visible);
  const article = visible.find((a) => a.id === articleId) ?? visible[0];
  const hits = searchArticles(visible, query);

  const item = (id: string, title: string) => (
    <li key={id}>
      <Link
        to="/help"
        search={{ article: id }}
        onClick={() => setQuery("")}
        aria-current={!query && article?.id === id ? "page" : undefined}
        className="block rounded px-2 py-1 hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-semibold"
      >
        {title}
      </Link>
    </li>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>{t().help.title}</PageTitle>
        <SearchInput
          aria-label={t().help.search}
          placeholder={t().help.search}
          className="max-w-sm"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t().help.noArticles}</p>
      ) : (
        <div className="grid items-start gap-6 md:grid-cols-[14rem_1fr]">
          <nav aria-label={t().help.sectionsNav} className="grid gap-4 text-sm">
            {tree.sections.map((s) => (
              <section key={s.dir} className="grid gap-1">
                <h2 className="px-2 font-semibold text-muted-foreground">{s.title}</h2>
                <ul>{s.articles.map((a) => item(a.id, a.title))}</ul>
              </section>
            ))}
            {(tree.common.length > 0 || tree.faq) && (
              <ul>
                {tree.common.map((a) => item(a.id, a.title))}
                {tree.faq && item(tree.faq.id, t().help.faq)}
              </ul>
            )}
          </nav>
          {query.trim() ? (
            <section aria-label={t().help.results} className="grid gap-3 text-sm">
              {hits.length === 0 ? (
                <p className="text-muted-foreground">{t().help.nothingFound}</p>
              ) : (
                <ul className="grid gap-3">
                  {hits.map(({ article: a, snippet }) => (
                    <li key={a.id}>
                      <button
                        type="button"
                        className="font-medium underline"
                        onClick={() => {
                          setQuery("");
                          void navigate({ search: { article: a.id } });
                        }}
                      >
                        {a.title}
                      </button>
                      {snippet && <p className="text-muted-foreground">{snippet}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : (
            article && <HelpArticleView article={article} />
          )}
        </div>
      )}
    </>
  );
}
