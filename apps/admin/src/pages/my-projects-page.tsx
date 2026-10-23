import { useProjects } from "@/features/queries";
import { useT } from "@/i18n";
import {
  canManagePlan,
  canManageUsers,
  canViewReports,
  canViewTeamWork,
  canViewVisits,
  ownProjects,
} from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { LoadState, PageTitle } from "./app-layout";
import { ProjectsTable } from "./projects-table";

/**
 * Project admin, observer, supervisor: the projects they are members of, with the sections of their
 * role (outlets, SKU, SKU lists, visit plan, users, visits and refused uploads — Project admin;
 * visits and refused uploads of the team — supervisor, task 4.5; reports and visits — observer,
 * task 5.11).
 */
export function MyProjectsPage() {
  const t = useT().projects;
  const user = useApi().session.get()?.user;
  const own = user ? ownProjects(user) : [];
  const results = useProjects(own.map((p) => p.projectId));
  const rows = own.flatMap((p, i) => {
    const project = results[i]?.data;
    if (!project || !user) return [];
    const manage = p.roles.includes("project_admin");
    return [
      {
        project,
        roles: p.roles,
        manage,
        visits: canViewVisits(user, p.projectId),
        team: canViewTeamWork(user, p.projectId),
        plan: canManagePlan(user, p.projectId),
        users: canManageUsers(user, p.projectId),
        reports: canViewReports(user, p.projectId),
      },
    ];
  });
  const pending = results.some((r) => r.isPending);
  const error = results.find((r) => r.error)?.error ?? null;
  return (
    <>
      <PageTitle>{t.title}</PageTitle>
      <LoadState isPending={pending} error={error} />
      {!pending && own.length === 0 && <p className="text-sm text-muted-foreground">{t.none}</p>}
      {rows.length > 0 && <ProjectsTable rows={rows} />}
    </>
  );
}
