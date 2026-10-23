import { EmptyState } from "@/components/empty-state";
import { ProjectsIcon } from "@/components/icons";
import { useProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { ownProjects } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { LoadState, PageTitle } from "./app-layout";
import { ProjectsTable } from "./projects-table";

/**
 * Project admin, observer, supervisor: the projects they are members of with their roles; a project
 * opens with the side menu of the sections of their role (issue 322).
 */
export function MyProjectsPage() {
  const t = useT().projects;
  const user = useApi().session.get()?.user;
  const own = user ? ownProjects(user) : [];
  const results = useProjects(own.map((p) => p.projectId));
  const rows = own.flatMap((p, i) => {
    const project = results[i]?.data;
    if (!project) return [];
    return [{ project, roles: p.roles }];
  });
  const pending = results.some((r) => r.isPending);
  const error = results.find((r) => r.error)?.error ?? null;
  return (
    <>
      <PageTitle>{t.title}</PageTitle>
      <LoadState isPending={pending} error={error} />
      {!pending && own.length === 0 && <EmptyState icon={ProjectsIcon}>{t.none}</EmptyState>}
      {rows.length > 0 && <ProjectsTable rows={rows} />}
    </>
  );
}
