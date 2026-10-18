import { useProjects } from "@/features/queries";
import { ownProjects } from "@/lib/access";
import { useApi } from "@/lib/api-context";
import { LoadState, PageTitle } from "./app-layout";
import { ProjectsTable } from "./projects-table";

/**
 * Project admin, observer, supervisor: the projects they are members of, read-only. Their own
 * sections come in slices 4–5.
 */
export function MyProjectsPage() {
  const user = useApi().session.get()?.user;
  const own = user ? ownProjects(user) : [];
  const results = useProjects(own.map((p) => p.projectId));
  const rows = own.flatMap((p, i) => {
    const project = results[i]?.data;
    return project ? [{ project, roles: p.roles, manage: p.roles.includes("project_admin") }] : [];
  });
  const pending = results.some((r) => r.isPending);
  const error = results.find((r) => r.error)?.error ?? null;
  return (
    <>
      <PageTitle>Projects</PageTitle>
      <LoadState isPending={pending} error={error} />
      {!pending && own.length === 0 && (
        <p className="text-sm text-muted-foreground">You are not a member of any project yet.</p>
      )}
      {rows.length > 0 && <ProjectsTable rows={rows} />}
    </>
  );
}
