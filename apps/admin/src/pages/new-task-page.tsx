import { Link, useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useMemo } from "react";
import { useCreateTasks, useProjects, useTaskAssignees, useTaskOutlets } from "@/features/queries";
import { TaskForm } from "@/features/task-form";
import { fileBase64 } from "@/lib/outlet-file";
import { localDate } from "@/lib/plan";
import { createRequest, taskFormErrors } from "@/lib/tasks";
import { LoadState, PageTitle } from "./app-layout";

/**
 * New tasks (task 4.9, В2, В3): one per chosen outlet. Platform admin and the Project admin set
 * them to anyone of the project, a supervisor — to their team (the API narrows both lists).
 * `?outlet=` comes from the «New task» button of an outlet card and puts that outlet in the form.
 */
export function NewTaskPage() {
  const { projectId } = useParams({ from: "/app/projects/$projectId/tasks/new" });
  const { outlet: outletId } = useSearch({ from: "/app/projects/$projectId/tasks/new" });
  const navigate = useNavigate();
  const project = useProjects([projectId])[0];
  const assignees = useTaskAssignees(projectId);
  const initial = useTaskOutlets(projectId, { search: "", outletId }, outletId !== undefined);
  // Without `?outlet=` the query is off, but its cache key («no search») may hold another
  // screen's list: the form then starts empty.
  const initialOutlets = outletId === undefined ? [] : (initial.data ?? []);
  const create = useCreateTasks(projectId);
  const timezone = project?.data?.timezone;
  const today = useMemo(() => localDate(new Date(), timezone), [timezone]);
  // The form takes its default assignees once: from answers read on this visit of the screen, not
  // from a cache an assignment made since may have outdated.
  const ready =
    project?.data &&
    assignees.data &&
    assignees.isFetchedAfterMount &&
    (outletId === undefined || (initial.data && initial.isFetchedAfterMount));

  return (
    <>
      <Link
        to="/projects/$projectId/tasks"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        ← Tasks
      </Link>
      <PageTitle>New task{project?.data ? `: ${project.data.name}` : ""}</PageTitle>
      <LoadState
        isPending={!ready && !assignees.error && !project?.error && !initial.error}
        error={assignees.error ?? project?.error ?? initial.error}
      />
      {ready && outletId !== undefined && initial.data?.length === 0 && (
        <p className="text-sm text-muted-foreground">
          This outlet is deactivated or not assigned to your team: choose outlets below.
        </p>
      )}
      {ready && (
        <TaskForm
          projectId={projectId}
          today={today}
          assignees={assignees.data ?? []}
          initialOutlets={initialOutlets}
          onCancel={() =>
            void navigate({ to: "/projects/$projectId/tasks", params: { projectId } })
          }
          onSubmit={async (values) => {
            try {
              const photo = values.photo ? await fileBase64(values.photo) : undefined;
              const { tasks } = await create.mutateAsync(createRequest(values, photo));
              const [only] = tasks;
              if (tasks.length === 1 && only) {
                await navigate({
                  to: "/projects/$projectId/tasks/$taskId",
                  params: { projectId, taskId: only.id },
                });
              } else {
                await navigate({ to: "/projects/$projectId/tasks", params: { projectId } });
              }
              return undefined;
            } catch (err) {
              return taskFormErrors(err);
            }
          }}
        />
      )}
    </>
  );
}
