import { Link, Outlet, useMatches, useParams } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { Brand } from "@/components/brand";
import {
  AccessLogIcon,
  AppVersionsIcon,
  ClientsIcon,
  HelpIcon,
  ProjectsIcon,
} from "@/components/icons";
import { AssistantButton } from "@/features/assistant";
import { ChatRealtimeConnection } from "@/features/chats/realtime";
import { ExportsMenu } from "@/features/exports";
import { ScreenHelp } from "@/features/help-panel";
import { MenuToggle, ProjectNav, useMenuHidden } from "@/features/project-nav";
import { UserMenu } from "@/features/user-menu";
import { useT } from "@/i18n";
import { canUseChats, canViewAppVersions, canViewReports } from "@/lib/access";
import { useApi } from "@/lib/api-context";

/**
 * Frame of the signed-in screens: navigation, help (task 7.11), the assistant (issue 144), the user,
 * sign-out; on the screens of a project — its side menu (issue 322), except the wide visit builder,
 * which needs the whole window.
 */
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
  const [menuHidden, setMenuHidden] = useMenuHidden();
  return (
    <div className="min-h-svh">
      {projectId && user && (
        <ChatRealtimeConnection projectId={projectId} enabled={canUseChats(user, projectId)} />
      )}
      <header className="border-b">
        <div className="flex h-14 items-center gap-6 px-6">
          <span className="font-semibold">
            <Brand />
          </span>
          <nav className="flex gap-4 text-sm [&_a]:flex [&_a]:items-center [&_a]:gap-1.5">
            {user?.is_platform_admin && (
              <Link to="/tenants" className="[&.active]:font-semibold [&.active]:text-link">
                <ClientsIcon className="size-4" />
                {t.nav.clients}
              </Link>
            )}
            {user?.is_platform_admin && (
              <Link to="/access-log" className="[&.active]:font-semibold">
                <AccessLogIcon className="size-4" />
                {t.nav.accessLog}
              </Link>
            )}
            {!user?.is_platform_admin && (
              <Link to="/projects" className="[&.active]:font-semibold [&.active]:text-link">
                <ProjectsIcon className="size-4" />
                {t.nav.projects}
              </Link>
            )}
            {user && canViewAppVersions(user) && (
              <Link to="/app-versions" className="[&.active]:font-semibold [&.active]:text-link">
                <AppVersionsIcon className="size-4" />
                {t.nav.appVersions}
              </Link>
            )}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm">
            {projectId && user && canViewReports(user, projectId) && (
              <ExportsMenu projectId={projectId} />
            )}
            {user && <AssistantButton key={user.id} user={user} />}
            <ScreenHelp user={user} />
            <Link to="/help" className="flex items-center gap-1.5 [&.active]:font-semibold">
              <HelpIcon className="size-4" />
              {t.nav.help}
            </Link>
            {user && <UserMenu email={user.email} onSignOut={() => void api.signOut()} />}
          </div>
        </div>
      </header>
      {projectId && user && !wide ? (
        <div
          className={`grid min-h-[calc(100svh-3.5rem)] ${menuHidden ? "" : "grid-cols-[14rem_minmax(0,1fr)]"}`}
        >
          {!menuHidden && (
            <aside className="sticky top-0 max-h-svh self-start overflow-y-auto p-4">
              <ProjectNav user={user} projectId={projectId} onHide={() => setMenuHidden(true)} />
            </aside>
          )}
          <main className={menuHidden ? "min-w-0 p-6" : "min-w-0 border-l p-6"}>
            {menuHidden && (
              <div className="mb-2 -ml-2">
                <MenuToggle hidden onToggle={() => setMenuHidden(false)} />
              </div>
            )}
            <div className={menuHidden ? "mx-auto grid max-w-5xl gap-6" : "grid max-w-5xl gap-6"}>
              <Outlet />
            </div>
          </main>
        </div>
      ) : (
        <main
          className={wide ? "grid gap-6 overflow-x-auto p-6" : "mx-auto grid max-w-5xl gap-6 p-6"}
        >
          <Outlet />
        </main>
      )}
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
