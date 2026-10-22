import type { components } from "@sfa/api-client";
import { Link, useParams } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CancelReasonsCard } from "@/features/cancel-reasons";
import { useProjectSettings, useProjects, useUpdateProjectSettings } from "@/features/queries";
import { ReportSettingsCard } from "@/features/report-settings";
import { PhotoRetentionCard } from "@/features/retention";
import { LoadState, PageTitle } from "./app-layout";

type ProjectSettings = components["schemas"]["ProjectSettings"];

/** `edit_window_hours` the API takes: 0–23. */
const EDIT_WINDOW_HOURS = Array.from({ length: 24 }, (_, h) => h);

/** «Until midnight», «Until 01:00 the next day» … (RFC-4 «Завершение», ADR-0036 п. 7). */
export function editWindowText(hours: number): string {
  return hours === 0
    ? "Until midnight of the visit day"
    : `Until ${String(hours).padStart(2, "0")}:00 the next day`;
}

/**
 * Platform admin, Project admin: settings of a project for devices (tasks 2.6 and 3.6, ADR-0031
 * п. 8, ADR-0036 п. 7), its cancellation reasons, the questions of its reports (task 5.7) and the
 * photo retention (task 7.4, ADR-0086).
 * Device settings reach the phones with the next sync, no new config version needed.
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
            <CardTitle>
              <h2>Mobile app</h2>
            </CardTitle>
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
      {settings.data && <VisitTimesCard projectId={projectId} saved={settings.data} />}
      {settings.data && <CancelReasonsCard projectId={projectId} />}
      {settings.data && <ReportSettingsCard projectId={projectId} />}
      {settings.data && <PhotoRetentionCard projectId={projectId} />}
    </>
  );
}

/** The correction window and the evening reminder (S3-5, Г9): one form, saved together. */
function VisitTimesCard({ projectId, saved }: { projectId: string; saved: ProjectSettings }) {
  const update = useUpdateProjectSettings(projectId);
  const [hours, setHours] = useState(saved.edit_window_hours);
  const [reminder, setReminder] = useState(saved.sync_reminder_time);
  const changed = hours !== saved.edit_window_hours || reminder !== saved.sync_reminder_time;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (reminder === "") return;
    update.mutate({ edit_window_hours: hours, sync_reminder_time: reminder });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Corrections and reminder</h2>
        </CardTitle>
        <CardDescription>
          Times are local to each outlet. Changes reach field workers with their next sync.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form aria-label="Corrections and reminder" className="grid gap-4" onSubmit={submit}>
          <div className="grid gap-1">
            <Label htmlFor="edit-window">Correction window</Label>
            <select
              id="edit-window"
              className="h-9 w-80 rounded-md border bg-transparent px-2 text-sm"
              value={hours}
              onChange={(e) => setHours(Number(e.target.value))}
            >
              {EDIT_WINDOW_HOURS.map((h) => (
                <option key={h} value={h}>
                  {editWindowText(h)}
                </option>
              ))}
            </select>
            <p className="text-xs text-muted-foreground">
              A field worker can correct a finished visit until then; after that it is read-only.
            </p>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="sync-reminder">Reminder about visits not sent</Label>
            <Input
              id="sync-reminder"
              type="time"
              className="w-32"
              value={reminder}
              required
              onChange={(e) => setReminder(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              If visits are still waiting to be sent at this time, the phone reminds the field
              worker.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={!changed || reminder === "" || update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
            {update.isSuccess && !changed && (
              <span className="text-sm text-muted-foreground">Saved</span>
            )}
          </div>
          {update.error && (
            <p role="alert" className="text-sm text-destructive">
              Could not save: {update.error.message}
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
