import { Link, useLocation, useMatches, useParams } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { articleForRoute, helpRoles, visibleArticles } from "@/lib/help";
import { HELP_ARTICLES } from "@/lib/help-content";
import type { SessionUser } from "@/lib/session";

// react-markdown loads with the first open article, not with every screen.
const HelpArticleView = lazy(() =>
  import("./help-article").then((m) => ({ default: m.HelpArticleView })),
);

/**
 * «?» of the header (S7-9): the article of the current screen in a side panel, the screen stays as
 * it is. No article for the screen (or none for the user's roles there) — no «?».
 */
export function ScreenHelp({ user }: { user: SessionUser | undefined }) {
  const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const projectId = useParams({ strict: false, select: (p) => p.projectId });
  const [open, setOpen] = useState(false);
  // Another screen closes the panel: its article is not the one the user asked for.
  const pathname = useLocation({ select: (l) => l.pathname });
  useEffect(() => {
    if (pathname) setOpen(false);
  }, [pathname]);
  const article = articleForRoute(
    visibleArticles(HELP_ARTICLES, helpRoles(user, projectId)),
    route,
  );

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
        aria-label="Help for this screen"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        ?
      </Button>
      {open && (
        <aside
          aria-label="Help for this screen"
          className="fixed inset-y-0 right-0 z-50 grid w-full max-w-md grid-rows-[auto_1fr] border-l bg-background shadow-lg"
        >
          <div className="flex items-center justify-between gap-3 border-b px-4 py-3 text-sm">
            <Link
              to="/help"
              search={{ article: article.id }}
              className="underline"
              onClick={() => setOpen(false)}
            >
              Open in Help
            </Link>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
          <div className="overflow-y-auto p-4">
            <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
              <HelpArticleView article={article} />
            </Suspense>
          </div>
        </aside>
      )}
    </>
  );
}
