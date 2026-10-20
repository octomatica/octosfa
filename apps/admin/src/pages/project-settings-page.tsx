import { Link, useParams } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useProjectSettings, useProjects, useUpdateProjectSettings } from "@/features/queries";
import { LoadState, PageTitle } from "./app-layout";

/**
 * Platform admin, Project admin: settings of a project for devices (task 2.6, ADR-0031 п. 8). They
 * reach the phones with the next sync, no new config version needed.
 */
export function ProjectSettingsPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/settings" });
  const project = useProjects([projectId])[0]?.data;
  const settings = useProjectSettings(projectId);
  const update = useUpdateProjectSettings(projectId);
  const markRest = settings.data?.mark_rest_on_shelf ?? false;
  return (
    <>
      <Link to="/" className="text-sm text-muted-foreground hover:underline">
        ← Projects
      </Link>
      <PageTitle>Project settings{project ? `: ${project.name}` : ""}</PageTitle>
      <LoadState isPending={settings.isPending} error={settings.error} />
      {settings.data && (
        <Card>
          <CardHeader>
            <CardTitle>Mobile app</CardTitle>
            <CardDescription>
              Changes reach field workers with their next sync; no new template version is needed.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2">
            <label className="flex items-start gap-3 text-sm">
              <input
                type="checkbox"
                role="switch"
                aria-checked={markRest}
                className="mt-1 size-4"
                checked={markRest}
                disabled={update.isPending}
                onChange={(e) => update.mutate({ mark_rest_on_shelf: e.target.checked })}
              />
              <span>
                <span className="font-medium">Mark the rest: on shelf</span>
                <span className="block text-muted-foreground">
                  In a per-product block, one button answers “Yes” to the first question in every
                  unanswered row of the current filter, with confirmation and 10 seconds to undo.
                  Off by default.
                </span>
              </span>
            </label>
            {update.error && (
              <p role="alert" className="text-sm text-destructive">
                Could not save: {update.error.message}
              </p>
            )}
          </CardContent>
        </Card>
      )}
    </>
  );
}
