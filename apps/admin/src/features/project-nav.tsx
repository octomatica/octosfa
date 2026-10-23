import { Link, useMatches, useNavigate } from "@tanstack/react-router";
import { useProjects, useTenantProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { ownProjects } from "@/lib/access";
import { isSectionActive, projectSections } from "@/lib/project-nav";
import type { SessionUser } from "@/lib/session";

/**
 * The side menu of every screen of a project (issue 322, RFC-4 «Навигация админки»): the project
 * with a switch to the user's other projects, then the sections of their role in groups.
 */
export function ProjectNav({ user, projectId }: { user: SessionUser; projectId: string }) {
  const t = useT().projectNav;
  const route = useMatches({ select: (matches) => matches.at(-1)?.fullPath ?? "" });
  return (
    <nav aria-label={t.label} className="grid content-start gap-5 text-sm">
      <ProjectSwitch user={user} projectId={projectId} />
      {projectSections(user, projectId).map((group) => (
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
                        ? "block rounded-md bg-accent px-2 py-1.5 font-medium text-accent-foreground"
                        : "block rounded-md px-2 py-1.5 hover:bg-accent hover:text-accent-foreground"
                    }
                  >
                    {s.label}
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
