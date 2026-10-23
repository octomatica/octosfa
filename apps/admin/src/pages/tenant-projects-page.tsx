import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CreateProjectForm } from "@/features/create-project-form";
import { useCreateProject, useTenantProjects, useTenants } from "@/features/queries";
import { useT } from "@/i18n";
import { formErrors } from "@/lib/errors";
import { LoadState, PageTitle } from "./app-layout";
import { ProjectsTable } from "./projects-table";

/** Platform admin: projects of one client and a new project. */
export function TenantProjectsPage() {
  const t = useT().tenants;
  const { tenantId } = useParams({ from: "/app/tenants/$tenantId" });
  const tenant = useTenants().data?.find((t) => t.id === tenantId);
  const projects = useTenantProjects(tenantId);
  const create = useCreateProject(tenantId);
  return (
    <>
      <Link to="/tenants" className="text-sm text-muted-foreground hover:underline">
        {t.backToClients}
      </Link>
      <PageTitle>{tenant?.name ?? t.client}</PageTitle>
      <Card>
        <CardHeader>
          <CardTitle>{t.newProject}</CardTitle>
        </CardHeader>
        <CardContent>
          <CreateProjectForm
            onCreate={(project) =>
              create.mutateAsync(project).then(
                () => undefined,
                (err: unknown) => formErrors(err),
              )
            }
          />
        </CardContent>
      </Card>
      <LoadState isPending={projects.isPending} error={projects.error} />
      {projects.data &&
        (projects.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t.noProjects}</p>
        ) : (
          <ProjectsTable
            rows={projects.data.map((project) => ({
              project,
              manage: true,
              visits: true,
              plan: true,
              users: true,
              reports: true,
            }))}
          />
        ))}
    </>
  );
}
