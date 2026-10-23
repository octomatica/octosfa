import { Link } from "@tanstack/react-router";
import Markdown from "react-markdown";
import { useLanguage } from "@/i18n/locale";
import { type HelpArticle, linkedArticle } from "@/lib/help";
import { helpArticles } from "@/lib/help-texts";

/**
 * An article of the help as text (ADR-0084): react-markdown, raw HTML in an article is shown as
 * text, not run. A link to another article opens it on the help page.
 */
export function HelpArticleView({ article }: { article: HelpArticle }) {
  return (
    <article
      aria-label={article.title}
      className="grid gap-3 text-sm leading-relaxed [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_h2]:mt-3 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:mt-2 [&_h3]:font-semibold [&_li]:mt-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5"
    >
      <h2 className="text-xl font-semibold">{article.title}</h2>
      <Markdown
        components={{
          a: ({ href = "", children }) => {
            const id = linkedArticle(article.id, href);
            if (id !== undefined)
              return (
                <Link to="/help" search={{ article: id }} className="underline">
                  {children}
                </Link>
              );
            const external = /^https?:/.test(href);
            return (
              <a
                href={href}
                className="underline"
                {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
              >
                {children}
              </a>
            );
          },
        }}
      >
        {article.body}
      </Markdown>
    </article>
  );
}

/** The article `id` with its text in the interface language: what «?» opens (ADR-0084 п. 4). */
export function HelpArticleById({ id }: { id: string }) {
  const { locale } = useLanguage();
  const article = helpArticles(locale).find((a) => a.id === id);
  return article ? <HelpArticleView article={article} /> : null;
}
