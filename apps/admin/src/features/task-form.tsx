// The form of new tasks (task 4.9, В2, ADR-0057 п. 6): outlets found by search, each with who does
// the task there (by default from the outlet's assignment), the due date, the text, «photo
// required» and an example photo. One task per outlet; `onSubmit` returns the errors of a refused
// request.
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  defaultAssignee,
  hasErrors,
  outletText,
  TASK_DESCRIPTION_MAX,
  type TaskAssignee,
  type TaskFormErrors,
  type TaskFormValues,
  type TaskTargetOutlet,
  validateTaskForm,
} from "@/lib/tasks";
import { FormError } from "./field";
import { SEARCH_DELAY_MS, useDebounced } from "./list-controls";
import { selectClass } from "./plan-rule-form";
import { useTaskOutlets } from "./queries";

const textareaClass =
  "min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm aria-invalid:border-destructive";

function FieldError({ id, error }: { id: string; error: string | undefined }) {
  return error ? (
    <p id={id} className="text-sm text-destructive">
      {error}
    </p>
  ) : null;
}

/** Search of the outlets a task can be set at; «Add» puts one into the form. */
function OutletSearch({
  projectId,
  chosen,
  onAdd,
}: {
  projectId: string;
  chosen: ReadonlySet<string>;
  onAdd: (outlet: TaskTargetOutlet) => void;
}) {
  const [find, setFind] = useState("");
  const search = useDebounced(find, SEARCH_DELAY_MS);
  const found = useTaskOutlets(projectId, { search });
  const offered = (found.data ?? []).filter((o) => !chosen.has(o.id));
  return (
    <div className="grid gap-2">
      <Input
        type="search"
        aria-label="Search outlets"
        placeholder="Find by code, name, address or city"
        value={find}
        onChange={(e) => setFind(e.target.value)}
      />
      {found.data && found.data.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No outlets found. A supervisor sees the outlets assigned to their team.
        </p>
      )}
      {offered.length > 0 && (
        <ul aria-label="Found outlets" className="grid max-h-56 gap-1 overflow-y-auto text-sm">
          {offered.map((o) => (
            <li
              key={o.id}
              className="flex items-center justify-between gap-3 rounded-md border px-3 py-1.5"
            >
              <span>
                {outletText(o)}
                {(o.address || o.city) && (
                  <span className="block text-xs text-muted-foreground">
                    {[o.address, o.city].filter(Boolean).join(", ")}
                  </span>
                )}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={`Add ${outletText(o)}`}
                onClick={() => onAdd(o)}
              >
                Add
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Preview of the chosen example photo; the object URL lives as long as the file is chosen. */
function PhotoPreview({ file }: { file: File }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  return (
    <img src={url} alt="Chosen example" className="h-32 w-40 rounded-md border object-cover" />
  );
}

export function TaskForm({
  projectId,
  today,
  assignees,
  initialOutlets = [],
  onSubmit,
  onCancel,
}: {
  projectId: string;
  /** Today in the project's time zone: the default and the earliest due date. */
  today: string;
  /** Who the user may set tasks to. */
  assignees: TaskAssignee[];
  /** Outlets already in the form (the «New task» button of an outlet card). */
  initialOutlets?: TaskTargetOutlet[];
  onSubmit: (values: TaskFormValues) => Promise<TaskFormErrors | undefined>;
  onCancel: () => void;
}) {
  const id = useId();
  const [values, setValues] = useState<TaskFormValues>(() => ({
    items: initialOutlets.map((outlet) => ({
      outlet,
      assigneeId: defaultAssignee(outlet, assignees),
    })),
    dueDate: today,
    description: "",
    photoRequired: false,
    photo: null,
  }));
  const [errors, setErrors] = useState<TaskFormErrors>({});
  const [pending, setPending] = useState(false);
  const chosen = useMemo(() => new Set(values.items.map((i) => i.outlet.id)), [values.items]);
  const set = <K extends keyof TaskFormValues>(key: K, value: TaskFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  // An item error belongs to its row: removing or changing a row drops the errors of the rows.
  const setItems = (items: TaskFormValues["items"]) => {
    set("items", items);
    setErrors(({ items: _, ...rest }) => rest);
  };

  async function submit(event: FormEvent) {
    event.preventDefault();
    const invalid = validateTaskForm(values, today);
    if (hasErrors(invalid)) return setErrors(invalid);
    setPending(true);
    const refused = await onSubmit(values);
    setPending(false);
    setErrors(refused ?? {});
  }

  const describedBy = (field: keyof TaskFormErrors) =>
    errors[field] ? `${id}-${field}-error` : undefined;
  const count = values.items.length;

  return (
    <Card>
      <CardHeader>
        <CardTitle>New task</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate aria-label="Task form" className="grid gap-5">
          <fieldset className="grid gap-3" aria-describedby={describedBy("outlets")}>
            <legend className="mb-1 text-sm font-medium">Outlets</legend>
            <p className="text-xs text-muted-foreground">
              Each outlet gets its own task. The assignee is the field worker of the outlet; change
              it if needed.
            </p>
            {count > 0 && (
              <ul aria-label="Outlets of the task" className="grid gap-2">
                {values.items.map((item, i) => {
                  const error = errors.items?.[i];
                  return (
                    <li key={item.outlet.id} className="grid gap-1 rounded-md border p-3">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="min-w-48 flex-1 text-sm">{outletText(item.outlet)}</span>
                        <select
                          aria-label={`Assignee at ${outletText(item.outlet)}`}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `${id}-item-${i}-error` : undefined}
                          className={`${selectClass} max-w-64`}
                          value={item.assigneeId}
                          onChange={(e) =>
                            setItems(
                              values.items.map((x, j) =>
                                j === i ? { ...x, assigneeId: e.target.value } : x,
                              ),
                            )
                          }
                        >
                          <option value="">Choose who does it…</option>
                          {assignees.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                              {a.role === "supervisor" ? " (supervisor)" : ""}
                            </option>
                          ))}
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={`Remove ${outletText(item.outlet)}`}
                          onClick={() => setItems(values.items.filter((_, j) => j !== i))}
                        >
                          Remove
                        </Button>
                      </div>
                      <FieldError id={`${id}-item-${i}-error`} error={error} />
                    </li>
                  );
                })}
              </ul>
            )}
            <FieldError id={`${id}-outlets-error`} error={errors.outlets} />
            <OutletSearch
              projectId={projectId}
              chosen={chosen}
              onAdd={(outlet) =>
                setItems([
                  ...values.items,
                  { outlet, assigneeId: defaultAssignee(outlet, assignees) },
                ])
              }
            />
          </fieldset>

          <div className="grid gap-2 sm:max-w-56">
            <Label htmlFor={`${id}-due`}>Due date</Label>
            <Input
              id={`${id}-due`}
              type="date"
              min={today}
              value={values.dueDate}
              aria-invalid={errors.dueDate ? true : undefined}
              aria-describedby={describedBy("dueDate")}
              onChange={(e) => set("dueDate", e.target.value)}
            />
            <FieldError id={`${id}-dueDate-error`} error={errors.dueDate} />
            <p className="text-xs text-muted-foreground">
              The last day, in the project's time zone. After it the task is overdue and leaves the
              phone.
            </p>
          </div>

          <div className="grid gap-2">
            <Label htmlFor={`${id}-text`}>Task</Label>
            <textarea
              id={`${id}-text`}
              className={textareaClass}
              maxLength={TASK_DESCRIPTION_MAX}
              placeholder="What to do at the outlet"
              value={values.description}
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={describedBy("description")}
              onChange={(e) => set("description", e.target.value)}
            />
            <FieldError id={`${id}-description-error`} error={errors.description} />
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={values.photoRequired}
              onChange={(e) => set("photoRequired", e.target.checked)}
            />
            Photo required: the employee marks the task done only with a photo
          </label>

          <div className="grid gap-2">
            <Label htmlFor={`${id}-photo`}>Example photo (optional)</Label>
            {values.photo ? (
              <div className="flex items-end gap-3">
                <PhotoPreview file={values.photo} />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    set("photo", null);
                    setErrors(({ photo: _, ...rest }) => rest);
                  }}
                >
                  Remove photo
                </Button>
              </div>
            ) : (
              <Input
                id={`${id}-photo`}
                type="file"
                accept="image/jpeg"
                aria-invalid={errors.photo ? true : undefined}
                aria-describedby={describedBy("photo")}
                onChange={(e) => set("photo", e.target.files?.[0] ?? null)}
              />
            )}
            <FieldError id={`${id}-photo-error`} error={errors.photo} />
            <p className="text-xs text-muted-foreground">
              JPEG up to 2 MB. The employee sees it in the task on the phone, also offline.
            </p>
          </div>

          <FormError message={errors.form} />
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Setting…" : count > 1 ? `Set ${count} tasks` : "Set task"}
            </Button>
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
