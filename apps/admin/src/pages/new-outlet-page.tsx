import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { OutletForm } from "@/features/outlet-form";
import { useCreateOutlet, useProjects } from "@/features/queries";
import { useT } from "@/i18n";
import { createRequest, outletFormErrors } from "@/lib/outlet-form";
import { PageTitle } from "./app-layout";

/** Platform admin, Project admin: a new outlet by hand (task 3.5, S3-6); then its card. */
export function NewOutletPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/outlets/new" });
  const project = useProjects([projectId])[0]?.data;
  const create = useCreateOutlet(projectId);
  const navigate = useNavigate();
  const t = useT().outlets;
  const toList = () => navigate({ to: "/projects/$projectId/outlets", params: { projectId } });
  return (
    <>
      <Link
        to="/projects/$projectId/outlets"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {t.back}
      </Link>
      <PageTitle>{t.newTitle(project?.name)}</PageTitle>
      <OutletForm
        submitLabel={t.create}
        onCancel={() => void toList()}
        onSubmit={async (values) => {
          try {
            const outlet = await create.mutateAsync(createRequest(values));
            await navigate({
              to: "/projects/$projectId/outlets/$outletId",
              params: { projectId, outletId: outlet.id },
            });
            return undefined;
          } catch (err) {
            return outletFormErrors(err);
          }
        }}
      />
    </>
  );
}
