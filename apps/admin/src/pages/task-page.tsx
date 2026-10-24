import { Link, useParams } from "@tanstack/react-router";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { CancelledIcon, EditIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SendToChat } from "@/features/chats/send-to-chat";
import { ConfirmAction } from "@/features/confirm-action";
import { FormError } from "@/features/field";
import { useProjects, useTask, useUpdateTask } from "@/features/queries";
import { DeletedPhoto } from "@/features/retention";
import { TaskPhotos } from "@/features/task-photos";
import { useT } from "@/i18n";
import { ApiError } from "@/lib/errors";
import { localDate } from "@/lib/plan";
import {
  type AdminTaskCard,
  type AdminTaskResult,
  editRequest,
  isChangeable,
  outletText,
  personText,
  TASK_DESCRIPTION_MAX,
  TASK_STATUS_LABELS,
  type TaskFormErrors,
  taskFormErrors,
  validateTaskEdit,
} from "@/lib/tasks";
import { dateText, localDateTime } from "@/lib/visit-format";
import { LoadState, PageTitle } from "./app-layout";

/**
 * The card of a task (task 4.9, В2, S4-1, S4-6): what to do, where, by whom and until when, the
 * example photo, and the results the visits sent — «done», the comment and the photos, the visit
 * that closed the task first. An open or overdue task can get another text or due date, or be
 * cancelled by whoever may change it (`can_change`: not a supervisor it is set to); a done or
 * cancelled one stays as it is (ADR-0054 п. 1, 3).
 */
export function TaskPage() {
  const { projectId, taskId } = useParams({ from: "/app/projects/$projectId/tasks/$taskId" });
  const task = useTask(projectId, taskId);
  const project = useProjects([projectId])[0]?.data;
  const notFound = task.error instanceof ApiError && task.error.status === 404;
  const m = useT().tasks;
  return (
    <>
      <Link
        to="/projects/$projectId/tasks"
        params={{ projectId }}
        className="text-sm text-muted-foreground hover:underline"
      >
        {m.backToTasks}
      </Link>
      {notFound ? (
        <p role="alert" className="text-sm text-destructive">
          {m.notFound}
        </p>
      ) : (
        <LoadState isPending={task.isPending} error={task.error} />
      )}
      {task.data && project && (
        <TaskCard projectId={projectId} task={task.data} timeZone={project.timezone} />
      )}
    </>
  );
}

type Fact = [term: string, value: ReactNode];

function TaskCard({
  projectId,
  task,
  timeZone,
}: {
  projectId: string;
  task: AdminTaskCard;
  timeZone: string;
}) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | undefined>();
  const update = useUpdateTask(projectId, task.id);
  const at = (iso: string) => localDateTime(iso, timeZone);
  const texts = useT();
  const m = texts.tasks;
  const facts: Fact[] = [
    [m.outlet, outletText(task.outlet)],
    [m.address, [task.outlet.address, task.outlet.city].filter(Boolean).join(", ") || "—"],
    [m.assignee, personText(task.assignee)],
    [m.dueDate, dateText(task.due_date)],
    [m.status, TASK_STATUS_LABELS[task.status]],
    [m.photoRequired, task.photo_required ? m.yes : m.no],
    [m.setBy, `${personText(task.author)}, ${at(task.created_at)}`],
    ...(task.done_at
      ? ([
          [
            m.done,
            <>
              {at(task.done_at)}
              {task.done_visit_id && (
                <>
                  {" · "}
                  <Link
                    to="/projects/$projectId/visits/$visitId"
                    params={{ projectId, visitId: task.done_visit_id }}
                    className="underline"
                  >
                    {m.openVisitLower}
                  </Link>
                </>
              )}
            </>,
          ],
        ] as Fact[])
      : []),
    ...(task.cancelled_at ? ([[m.cancelled, at(task.cancelled_at)]] as Fact[]) : []),
  ];

  async function cancel() {
    setNotice(undefined);
    try {
      await update.mutateAsync({ status: "cancelled" });
      setNotice({ error: false, text: m.cancelledNotice });
    } catch (err) {
      setNotice({
        error: true,
        text: taskFormErrors(err, "change").form ?? m.couldNotCancel,
      });
    }
  }

  return (
    <>
      <PageTitle>{m.cardTitle(outletText(task.outlet))}</PageTitle>
      <SendToChat entity={{ kind: "task", id: task.id }} />
      <Card>
        <CardContent className="grid gap-4">
          <p className="whitespace-pre-wrap text-base">{task.description}</p>
          <dl
            aria-label={m.details}
            className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm"
          >
            {facts.map(([term, value]) => (
              <div key={term} className="contents">
                <dt className="text-muted-foreground">{term}</dt>
                <dd
                  className={
                    term === m.status && task.status === "expired" ? "text-warning" : undefined
                  }
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {task.has_example_photo && (
            <figure className="grid w-40 gap-1" aria-label={m.examplePhotoLabel}>
              {task.example_photo_deleted_at ? (
                <DeletedPhoto deletedAt={task.example_photo_deleted_at} timeZone={timeZone} />
              ) : task.example_photo_url ? (
                <a href={task.example_photo_url} target="_blank" rel="noreferrer">
                  <img
                    src={task.example_photo_url}
                    alt={m.example}
                    className="h-32 w-40 rounded-md border object-cover"
                    referrerPolicy="no-referrer"
                  />
                </a>
              ) : (
                <div className="grid h-32 w-40 place-items-center rounded-md border border-dashed text-xs text-muted-foreground">
                  {m.notUploaded}
                </div>
              )}
              <figcaption className="text-xs">{m.examplePhotoLabel}</figcaption>
            </figure>
          )}
          {isChangeable(task) && task.can_change && !editing && (
            <div className="flex flex-wrap items-start gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <EditIcon className="size-4" />
                {m.edit}
              </Button>
              <ConfirmAction label={m.cancelTask} icon={CancelledIcon} onConfirm={cancel}>
                {m.cancelHelp}
              </ConfirmAction>
            </div>
          )}
          {notice && (
            <p
              role={notice.error ? "alert" : "status"}
              className={notice.error ? "text-sm text-destructive" : "text-sm"}
            >
              {notice.text}
            </p>
          )}
        </CardContent>
      </Card>
      {editing && (
        <EditTask
          task={task}
          today={localDate(new Date(), timeZone)}
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            try {
              await update.mutateAsync(body);
              setEditing(false);
              setNotice({
                error: false,
                text: m.savedNotice,
              });
              return undefined;
            } catch (err) {
              return taskFormErrors(err, "change");
            }
          }}
        />
      )}
      <Results projectId={projectId} task={task} timeZone={timeZone} />
    </>
  );
}

function EditTask({
  task,
  today,
  onSubmit,
  onCancel,
}: {
  task: AdminTaskCard;
  today: string;
  onSubmit: (body: {
    description?: string;
    due_date?: string;
  }) => Promise<TaskFormErrors | undefined>;
  onCancel: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState({ description: task.description, dueDate: task.due_date });
  const [errors, setErrors] = useState<TaskFormErrors>({});
  const [pending, setPending] = useState(false);
  const texts = useT();
  const m = texts.tasks;

  async function submit(event: FormEvent) {
    event.preventDefault();
    // An overdue task keeps its past date unless the admin moves it.
    const invalid = validateTaskEdit(values, values.dueDate === task.due_date ? "" : today);
    if (Object.keys(invalid).length > 0) return setErrors(invalid);
    const body = editRequest(task, values);
    if (!body) return onCancel();
    setPending(true);
    const refused = await onSubmit(body);
    setPending(false);
    setErrors(refused ?? {});
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{m.editTask}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label={m.editTask} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-text`}>{m.task}</Label>
            <textarea
              id={`${id}-text`}
              className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
              maxLength={TASK_DESCRIPTION_MAX}
              value={values.description}
              aria-invalid={errors.description ? true : undefined}
              onChange={(e) => setValues((v) => ({ ...v, description: e.target.value }))}
            />
            {errors.description && <p className="text-sm text-destructive">{errors.description}</p>}
          </div>
          <div className="grid gap-2 sm:max-w-56">
            <Label htmlFor={`${id}-due`}>{m.dueDate}</Label>
            <Input
              id={`${id}-due`}
              type="date"
              min={today}
              value={values.dueDate}
              aria-invalid={errors.dueDate ? true : undefined}
              onChange={(e) => setValues((v) => ({ ...v, dueDate: e.target.value }))}
            />
            {errors.dueDate && <p className="text-sm text-destructive">{errors.dueDate}</p>}
          </div>
          <FormError message={errors.form} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? texts.common.saving : texts.common.save}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              {texts.common.cancel}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Results of the task in the visits that sent them (ADR-0057 п. 3), first received first. */
function Results({
  projectId,
  task,
  timeZone,
}: {
  projectId: string;
  task: AdminTaskCard;
  timeZone: string;
}) {
  const { results } = task;
  const m = useT().tasks;
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{m.result}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {results.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.noResults}</p>
        ) : (
          <ul aria-label={m.results} className="grid gap-4">
            {results.map((r) => (
              <Result
                key={r.visit_id}
                projectId={projectId}
                result={r}
                closing={r.visit_id === task.done_visit_id}
                timeZone={timeZone}
              />
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">{m.projectTime}</p>
      </CardContent>
    </Card>
  );
}

function Result({
  projectId,
  result: r,
  closing,
  timeZone,
}: {
  projectId: string;
  result: AdminTaskResult;
  /** The visit that closed the task. */
  closing: boolean;
  timeZone: string;
}) {
  const m = useT().tasks;
  return (
    <li
      className="grid gap-2 border-b pb-4 text-sm last:border-0 last:pb-0"
      aria-label={m.resultOf(personText(r.author))}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className={r.done ? "font-medium text-success" : "font-medium"}>
          {r.done ? m.done : m.notMarked}
        </span>
        <span>{personText(r.author)}</span>
        <span className="text-muted-foreground">
          {m.visitTimes(
            localDateTime(r.started_at, timeZone),
            localDateTime(r.received_at, timeZone),
          )}
        </span>
        <Link
          to="/projects/$projectId/visits/$visitId"
          params={{ projectId, visitId: r.visit_id }}
          className="underline"
        >
          {m.openVisit}
        </Link>
        {closing && <span className="text-xs text-muted-foreground">{m.closed}</span>}
      </div>
      <p className="whitespace-pre-wrap">
        {r.comment ?? <span className="text-muted-foreground">{m.noComment}</span>}
      </p>
      <TaskPhotos photos={r.photos} name={m.ofPerson(personText(r.author))} timeZone={timeZone} />
    </li>
  );
}
