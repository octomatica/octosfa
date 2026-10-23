// Tasks of a project in the admin (task 4.9, В2, В3, ADR-0054, ADR-0057): statuses in words, the
// checks of the task form, its request bodies, a refused request next to its field. Limits mirror
// `TaskCreateInput` in admin.yaml (tasks.test.ts compares them); the API stays the authority.
import type { components } from "@sfa/api-client";
import { t } from "@/i18n";
import { ApiError, cannotReach } from "./errors";

type Schemas = components["schemas"];
export type AdminTask = Schemas["AdminTask"];
export type AdminTaskCard = Schemas["AdminTaskCard"];
export type AdminTaskResult = Schemas["AdminTaskResult"];
export type TaskStatus = Schemas["TaskStatus"];
export type TaskAssignee = Schemas["TaskAssignee"];
export type TaskTargetOutlet = Schemas["TaskTargetOutlet"];
export type TaskResultPhoto = Schemas["TaskResultPhoto"];

export const TASK_DESCRIPTION_MAX = 2000;
/** The example photo: JPEG up to 2 MB (ADR-0020, ADR-0054 п. 5). */
export const EXAMPLE_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** Outlets of one request (`items` of `TaskCreateInput`). */
export const TASK_OUTLETS_MAX = 200;

/** `expired` is an open task after its due date (ADR-0054 п. 4). */
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  get open() {
    return t().tasks.statuses.open;
  },
  get expired() {
    return t().tasks.statuses.expired;
  },
  get done() {
    return t().tasks.statuses.done;
  },
  get cancelled() {
    return t().tasks.statuses.cancelled;
  },
};

/** Statuses in the order of the status filter. */
export const TASK_STATUSES: readonly TaskStatus[] = ["open", "expired", "done", "cancelled"];

/** Done and cancelled tasks are not changed (409, ADR-0054 п. 3); an overdue one still is. */
export const isChangeable = (t: Pick<AdminTask, "status">) =>
  t.status === "open" || t.status === "expired";

/** The outlet in one line: `O-1 · Outlet`. */
export const outletText = (o: { external_code: string; name: string }) =>
  `${o.external_code} · ${o.name}`;

/** A person of a task; `null` — not a member of the project (a Platform admin, a removed member). */
export const personText = (p: { name: string | null }) => p.name ?? t().tasks.notMember;

/**
 * Who the task goes to by default (В2, ADR-0057 п. 2): the first of the outlet's assignees the user
 * may set tasks to; empty — none, the admin chooses.
 */
export function defaultAssignee(
  outlet: Pick<TaskTargetOutlet, "assignee_ids">,
  assignees: readonly Pick<TaskAssignee, "id">[],
): string {
  return outlet.assignee_ids.find((id) => assignees.some((a) => a.id === id)) ?? "";
}

/** An outlet of the form and who does the task there; `assigneeId` empty — not chosen. */
export interface TaskItem {
  outlet: TaskTargetOutlet;
  assigneeId: string;
}

export interface TaskFormValues {
  items: TaskItem[];
  /** `YYYY-MM-DD`, the last day of the task in the project's time zone. */
  dueDate: string;
  description: string;
  photoRequired: boolean;
  /** The example photo file; `null` — none. */
  photo: File | null;
}

/** `items` — by the index of the item: an error of its assignee or outlet. */
export interface TaskFormErrors {
  outlets?: string;
  items?: Record<number, string>;
  dueDate?: string;
  description?: string;
  photo?: string;
  form?: string;
}

export const hasErrors = (e: TaskFormErrors) =>
  Object.entries(e).some(([key, value]) =>
    key === "items" ? Object.keys(value ?? {}).length > 0 : value !== undefined,
  );

/** What is wrong with a new task; `today` — today in the project's time zone. */
export function validateTaskForm(v: TaskFormValues, today: string): TaskFormErrors {
  const errors: TaskFormErrors = {};
  const e = t().tasks.errors;
  if (v.items.length === 0) errors.outlets = e.addOutlet;
  else if (v.items.length > TASK_OUTLETS_MAX) errors.outlets = e.tooMany(TASK_OUTLETS_MAX);
  const items: Record<number, string> = {};
  v.items.forEach((item, i) => {
    if (!item.assigneeId) items[i] = e.chooseWho;
  });
  if (Object.keys(items).length > 0) errors.items = items;
  Object.assign(
    errors,
    validateTaskEdit({ dueDate: v.dueDate, description: v.description }, today),
  );
  if (v.photo) {
    if (v.photo.type !== "image/jpeg") errors.photo = e.jpeg;
    else if (v.photo.size > EXAMPLE_PHOTO_MAX_BYTES) errors.photo = e.size;
  }
  return errors;
}

/** The text and the due date: of a new task and of a change. */
export function validateTaskEdit(
  v: { dueDate: string; description: string },
  today: string,
): Pick<TaskFormErrors, "dueDate" | "description"> {
  const errors: Pick<TaskFormErrors, "dueDate" | "description"> = {};
  const e = t().tasks.errors;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dueDate)) errors.dueDate = e.chooseDue;
  // Online the admin sees today: a past date is a typo, the API refuses it too (ADR-0054 п. 4).
  else if (v.dueDate < today) errors.dueDate = e.pastDue;
  const text = v.description.trim();
  if (text === "") errors.description = e.describe;
  else if (v.description.length > TASK_DESCRIPTION_MAX)
    errors.description = e.tooLong(TASK_DESCRIPTION_MAX);
  return errors;
}

/** Body of `POST /tasks`: one task per item, the example photo as base64. */
export function createRequest(v: TaskFormValues, photoBase64: string | undefined) {
  return {
    items: v.items.map((i) => ({ outlet_id: i.outlet.id, assignee_id: i.assigneeId })),
    due_date: v.dueDate,
    description: v.description.trim(),
    photo_required: v.photoRequired,
    example_photo: photoBase64 === undefined ? null : { content_base64: photoBase64 },
  };
}

/** Body of `PATCH /tasks/{id}` for a change of text or date: only what differs; `undefined` — none. */
export function editRequest(
  task: Pick<AdminTask, "description" | "due_date">,
  v: { dueDate: string; description: string },
) {
  const body: { description?: string; due_date?: string } = {};
  const text = v.description.trim();
  if (text !== task.description) body.description = text;
  if (v.dueDate !== task.due_date) body.due_date = v.dueDate;
  return Object.keys(body).length > 0 ? body : undefined;
}

/**
 * A refused request next to its field: the API names it in its message (`body/items/N/…`,
 * `body/due_date …`); 403 — setting: an assignee outside the supervisor's team; changing: a task
 * the user neither set nor is a supervisor of its assignee for (ADR-0054 п. 1).
 */
export function taskFormErrors(err: unknown, action: "set" | "change" = "set"): TaskFormErrors {
  if (!(err instanceof ApiError)) return { form: cannotReach() };
  const e = t().tasks.errors;
  if (err.status === 403) return { form: action === "set" ? e.ownTeam : e.changeOwn };
  if (err.status === 400) {
    const item = /body\/items\/(\d+)[/ ]/.exec(err.message);
    if (item) return { items: { [Number(item[1])]: itemMessage(err.message) } };
    if (err.message.includes("body/due_date")) return { dueDate: e.pastDue };
    if (err.message.includes("body/description")) return { description: e.describe };
    if (err.message.includes("body/example_photo")) return { photo: photoMessage(err.message) };
  }
  if (err.status === 409) return { form: e.closed };
  return { form: err.message };
}

/** By the path: `body/items/N` — the item repeats another, `…/assignee_id`, `…/outlet_id`. */
function itemMessage(message: string): string {
  const e = t().tasks.errors;
  if (/body\/items\/\d+ /.test(message)) return e.repeated;
  if (message.includes("assignee_id")) return e.notAssignee;
  return e.notOutlet;
}

const photoMessage = (message: string) =>
  message.includes("JPEG") ? t().tasks.errors.jpeg : t().tasks.errors.size;
