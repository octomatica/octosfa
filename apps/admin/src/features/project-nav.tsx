import { Link, useMatches, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { HideMenuIcon, ShowMenuIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useAvailableChats } from "@/features/chats/queries";
import { useProjects, useTenantProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { canUseChats, canViewDayMap, ownProjects, showsOrdersItem } from "@/lib/access";
import { isSectionActive, projectSections } from "@/lib/project-nav";
import type { SessionUser } from "@/lib/session";

/**
 * The side menu of every screen of a project (issue 322, RFC-4 «Навигация админки»): the project
 * with a switch to the user's other projects, then the sections of their role in groups.
 */
export function ProjectNav({
  user,
  projectId,
  onHide,
}: {
  user: SessionUser;
  projectId: string;
  /** «Hide menu» (issue 322): the screen takes the whole width until «Show menu». */
  onHide: () => void;
}) {
  const t = useT().projectNav;
  const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  const chats = useAvailableChats(projectId, canUseChats(user, projectId));
  const unread = useT().chats.unread;
  const project = useProjects([projectId])[0]?.data;
  const sections = projectSections(
    user,
    projectId,
    chats && { unread: chats.unread_total },
    canViewDayMap(user, project),
    showsOrdersItem(user, project),
  );
  return (
    <nav id={MENU_ID} aria-label={t.label} className="grid content-start gap-5 text-sm">
      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <ProjectSwitch user={user} projectId={projectId} />
        </div>
        <MenuToggle hidden={false} onToggle={onHide} />
      </div>
      {sections.map((group) => (
        <div key={group.label} className="grid gap-1">
          <p className="px-2 text-xs font-medium text-muted-foreground uppercase">{group.label}</p>
          <ul className="grid gap-0.5">
            {group.sections.map((s) => {
              const active = isSectionActive(s, route);
              return (
                <li key={s.to}>
                  <Link
                    to={s.to}
                    params={{ projectId }}
                    activeOptions={{ exact: true }}
                    aria-current={active ? "page" : undefined}
                    className={
                      active
                        ? "flex items-center gap-2.5 rounded-md bg-accent px-2 py-1.5 font-medium text-accent-foreground"
                        : "group flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
                    }
                  >
                    <s.icon
                      className={
                        active
                          ? "size-4 shrink-0 text-link"
                          : "size-4 shrink-0 text-muted-foreground group-hover:text-accent-foreground"
                      }
                    />
                    {s.label}
                    {s.badge ? (
                      <>
                        <span
                          aria-hidden="true"
                          className="ml-auto min-w-5 rounded-full bg-primary px-1.5 text-center text-xs font-semibold text-primary-foreground"
                        >
                          {s.badge}
                        </span>
                        <span className="sr-only">{unread(s.badge)}</span>
                      </>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * The open project and, when the user has others, a list to switch to one; the switch opens the
 * home page of the other project. A Platform admin switches among the projects of the same client.
 */
function ProjectSwitch({ user, projectId }: { user: SessionUser; projectId: string }) {
  const t = useT().projectNav;
  const navigate = useNavigate();
  const project = useProjects([projectId])[0]?.data;
  const own = useProjects(user.is_platform_admin ? [] : ownProjects(user).map((p) => p.projectId));
  const ofClient = useTenantProjects(project?.tenant_id ?? "", user.is_platform_admin);
  const projects = user.is_platform_admin
    ? (ofClient.data ?? [])
    : own.flatMap((r) => (r.data ? [r.data] : []));
  if (projects.length < 2)
    return <p className="truncate px-2 text-base font-semibold">{project?.name ?? t.label}</p>;
  return (
    <select
      aria-label={t.switcher}
      value={projectId}
      onChange={(e) =>
        void navigate({ to: "/projects/$projectId", params: { projectId: e.target.value } })
      }
      className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-base font-semibold"
    >
      {projects.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </select>
  );
}

const MENU_ID = "project-menu";
/** Key in localStorage: the menu is hidden in this browser (a convenience of one viewer). */
export const MENU_HIDDEN_KEY = "sfa.projectMenuHidden";

/** Whether the project menu is hidden, remembered in the browser; storage may be unavailable. */
export function useMenuHidden(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(MENU_HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const set = (value: boolean) => {
    try {
      if (value) localStorage.setItem(MENU_HIDDEN_KEY, "1");
      else localStorage.removeItem(MENU_HIDDEN_KEY);
    } catch {
      // Without storage the choice lasts until the page is reloaded.
    }
    setHidden(value);
  };
  return [hidden, set];
}

/** «Hide menu» in the menu, «Show menu» above the screen while it is hidden. */
export function MenuToggle({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const t = useT().projectNav;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="px-2"
      aria-label={hidden ? t.show : t.hide}
      title={hidden ? t.show : t.hide}
      aria-expanded={!hidden}
      aria-controls={hidden ? undefined : MENU_ID}
      onClick={onToggle}
    >
      {hidden ? <ShowMenuIcon className="size-4" /> : <HideMenuIcon className="size-4" />}
    </Button>
  );
}
