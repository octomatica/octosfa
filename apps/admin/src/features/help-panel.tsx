import { Link, useLocation, useMatches, useParams } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { ScreenHelpIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { articleForRoute, helpRoles, visibleArticles } from "@/lib/help";
import { HELP_INDEX } from "@/lib/help-content";
import type { SessionUser } from "@/lib/session";

// react-markdown and the texts load with the first open article, not with every screen.
const HelpArticleById = lazy(() =>
  import("./help-article").then((m) => ({ default: m.HelpArticleById })),
);

/**
 * «?» of the header (S7-9): the article of the current screen in a side panel, the screen stays as
 * it is. No article for the screen (or none for the user's roles there) — no «?».
 */
export function ScreenHelp({ user }: { user: SessionUser | undefined }) {
  const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const projectId = useParams({ strict: false, select: (p) => p.projectId });
  const t = useT();
  const [open, setOpen] = useState(false);
  // Another screen closes the panel: its article is not the one the user asked for.
  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    if (pathname) setOpen(false);
  }, [pathname]);
  const article = articleForRoute(visibleArticles(HELP_INDEX, helpRoles(user, projectId)), route);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!article) return null;
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="px-2"
        aria-label={t.help.screenHelp}
        title={t.help.screenHelp}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <ScreenHelpIcon className="size-4" />
      </Button>
      {open && (
        <aside
          aria-label={t.help.screenHelp}
          className="fixed inset-y-0 right-0 z-50 grid w-full max-w-md grid-rows-[auto_1fr] border-l bg-background shadow-lg"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3 text-sm">
            <Link
              to="/help"
              search={{ article: article.id }}
              className="underline"
              onClick={() => setOpen(false)}
            >
              {t.help.openInHelp}
            </Link>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {t.common.close}
            </Button>
          </div>
          <div className="overflow-y-auto p-4">
            <Suspense
              fallback={<p className="text-sm text-muted-foreground">{t.common.loading}</p>}
            >
              <HelpArticleById id={article.id} />
            </Suspense>
          </div>
        </aside>
      )}
    </>
  );
}
