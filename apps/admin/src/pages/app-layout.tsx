import { Link, Outlet, useMatches, useParams } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { Brand } from "@/components/brand";
import { ExportsMenu } from "@/features/exports";
import { ScreenHelp } from "@/features/help-panel";
import { UserMenu } from "@/features/user-menu";
import { useT } from "@/i18n";
import { canViewAppVersions, canViewReports } from "@/lib/access";
import { useApi } from "@/lib/api-context";

/** Frame of the signed-in screens: navigation, help (task 7.11), the user, sign-out. */
export function AppLayout() {
  const api = useApi();
  const t = useT();
  const user = useSyncExternalStore(
    (listener) => api.session.subscribe(listener),
    () => api.session.get()?.user,
  );
  // «Exports» of the header live in a project (an export belongs to one), for whoever opens its
  // reports (ADR-0076 п. 10), the client observer too (task 5.11, ADR-0074).
  const projectId = useParams({ strict: false, select: (p) => p.projectId });
  const wide = useMatches({ select: (matches) => matches.some((m) => m.staticData?.wide) });
  return (
    <div className="min-h-svh">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-6 px-6">
          <span className="font-semibold">
            <Brand />
          </span>
          <nav className="flex gap-4 text-sm">
            {user?.is_platform_admin && (
              <Link to="/tenants" className="[&.active]:font-semibold [&.active]:text-link">
                {t.nav.clients}
              </Link>
            )}
            {user?.is_platform_admin && (
              <Link to="/access-log" className="[&.active]:font-semibold">
                {t.nav.accessLog}
              </Link>
            )}
            {!user?.is_platform_admin && (
              <Link to="/projects" className="[&.active]:font-semibold [&.active]:text-link">
                {t.nav.projects}
              </Link>
            )}
            {user && canViewAppVersions(user) && (
              <Link to="/app-versions" className="[&.active]:font-semibold [&.active]:text-link">
                {t.nav.appVersions}
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {projectId && user && canViewReports(user, projectId) && (
              <ExportsMenu projectId={projectId} />
            )}
            <ScreenHelp user={user} />
            <Link to="/help" className="[&.active]:font-semibold">
              {t.nav.help}
            </Link>
            {user && <UserMenu email={user.email} onSignOut={() => void api.signOut()} />}
          </div>
        </div>
      </header>
      <main
        className={wide ? "grid gap-6 overflow-x-auto p-6" : "mx-auto grid max-w-5xl gap-6 p-6"}
      >
        <Outlet />
      </main>
    </div>
  );
}

export function PageTitle({ children }: { children: React.ReactNode }) {
  return <h1 className="text-2xl font-semibold">{children}</h1>;
}

/** Loading and error states of a list. */
export function LoadState({ isPending, error }: { isPending: boolean; error: Error | null }) {
  const t = useT();
  if (isPending) return <p className="text-sm text-muted-foreground">{t.common.loading}</p>;
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t.common.couldNotLoad(error.message)}
      </p>
    );
  return null;
}
