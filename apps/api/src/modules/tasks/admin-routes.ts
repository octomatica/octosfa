// HTTP of `tasks` under the admin prefix (`/api/admin/v1`): the tasks of a project, setting them
// on several outlets, change and cancellation (task 4.6, В2, В3, ADR-0054).
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { messages } from "../../i18n/index.ts";
import { type Auth, currentUser, ErrorResponse } from "../auth/index.ts";
import { PHOTO_MAX_BYTES, TaskResultPhoto, taskPhotoBody } from "../visits/index.ts";
import { CalendarDate, sendFailure, TaskDescription } from "./routes.ts";
import type { AdminTask, AdminTaskCard, TasksService } from "./service.ts";

const ProjectParams = z.object({ projectId: z.uuid() });
const TaskParams = ProjectParams.extend({ taskId: z.uuid() });

/** Base64 of a file of PHOTO_MAX_BYTES, rounded up. */
const MAX_PHOTO_BASE64 = Math.ceil(PHOTO_MAX_BYTES / 3) * 4;

const TaskStatus = z.enum(["open", "expired", "done", "cancelled"]).meta({
  id: "TaskStatus",
  description:
    "`expired` is not stored: an open task after the end of its due date in the project's time zone (ADR-0054 п. 4)",
});

const TaskListQuery = z
  .object({
    status: TaskStatus.optional(),
    assignee_id: z.uuid().optional(),
    outlet_id: z.uuid().optional(),
    /** Due date from, inclusive. */
    due_from: CalendarDate.optional(),
    due_to: CalendarDate.optional().meta({
      description: "Due date to, inclusive; not before `due_from`, otherwise 400",
    }),
    /** `next_cursor` of the previous page; the filters must stay the same. */
    cursor: z.string().min(1).max(500).optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .refine((q) => q.due_from === undefined || q.due_to === undefined || q.due_from <= q.due_to, {
    path: ["due_to"],
    error: () => messages().tasks.dueToBeforeFrom,
  });

const TaskPerson = z
  .object({
    id: z.uuid(),
    /** `null` — not a member of the project (a Platform admin, a removed member). */
    name: z.string().nullable(),
  })
  .meta({ id: "TaskPerson" });

const TaskOutlet = z
  .object({
    id: z.uuid(),
    external_code: z.string(),
    name: z.string(),
    address: z.string().nullable(),
    city: z.string().nullable(),
  })
  .meta({ id: "TaskOutlet" });

const AdminTaskBody = z
  .object({
    id: z.uuid(),
    outlet: TaskOutlet,
    assignee: TaskPerson,
    author: TaskPerson,
    /** Last day of the task in the project's time zone. */
    due_date: z.iso.date(),
    description: z.string(),
    photo_required: z.boolean(),
    status: TaskStatus,
    /** With `done`: server time of the result and the visit that sent it (task 4.7). */
    done_at: z.iso.datetime().nullable(),
    done_visit_id: z.uuid().nullable(),
    cancelled_at: z.iso.datetime().nullable(),
    has_example_photo: z.boolean(),
    created_at: z.iso.datetime(),
  })
  .meta({ id: "AdminTask" });

const AdminTaskResult = z
  .object({
    visit_id: z.uuid(),
    /** Local date of the outlet at the start of the visit. */
    local_date: z.iso.date(),
    /** Start of the visit by the device clock, and when the server accepted it. */
    started_at: z.iso.datetime(),
    received_at: z.iso.datetime(),
    author: TaskPerson,
    /** «Done» as the employee marked it; a result without it carries only a comment. */
    done: z.boolean(),
    comment: z.string().nullable(),
    photos: z.array(TaskResultPhoto),
  })
  .meta({ id: "AdminTaskResult" });

const AdminTaskCardBody = AdminTaskBody.extend({
  /** Presigned GET (15 minutes) of the uploaded example photo; `null` — none, or no storage. */
  example_photo_url: z.url().nullable(),
  /** The example photo was deleted by the project's photo retention (ADR-0086); `null` — not. */
  example_photo_deleted_at: z.iso.datetime().nullable(),
  /**
   * Every visit with a result of the task, first received first (ADR-0057 п. 3): two phones, or a
   * result without «done»; the one that closed the task is `done_visit_id`.
   */
  results: z.array(AdminTaskResult),
  /**
   * The user may change and cancel the task by right (ADR-0054 п. 1): admins, its author, a
   * supervisor of its assignee — not the assignee. Its status decides too: done and cancelled
   * tasks stay as they are.
   */
  can_change: z.boolean(),
}).meta({ id: "AdminTaskCard" });

const TaskAssignee = z
  .object({
    id: z.uuid(),
    name: z.string(),
    role: z.enum(["field_worker", "supervisor"]),
  })
  .meta({ id: "TaskAssignee" });

const TaskOutletQuery = z.object({
  /** Part of the code, name, address or city, ignoring case. */
  search: z.string().max(200).optional(),
  /** One outlet (the «New task» button of its card). */
  outlet_id: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

const TaskTargetOutlet = TaskOutlet.extend({
  /**
   * Field workers of the active assignment, oldest first: the first one the user may set tasks to
   * is the default assignee (ADR-0057 п. 2). For a supervisor — only people of their subtree.
   */
  assignee_ids: z.array(z.uuid()),
}).meta({ id: "TaskTargetOutlet" });

const TaskPage = z
  .object({
    /** Latest due date first. */
    tasks: z.array(AdminTaskBody),
    /** `null` — this is the last page. */
    next_cursor: z.string().nullable(),
  })
  .meta({ id: "TaskPage" });

const TaskCreate = z
  .strictObject({
    /** One task per item (В2): a point and who does it there. */
    items: z
      .array(z.strictObject({ outlet_id: z.uuid(), assignee_id: z.uuid() }))
      .min(1)
      .max(200),
    /** Not before today in the project's time zone. */
    due_date: CalendarDate,
    description: TaskDescription,
    photo_required: z.boolean(),
    /** JPEG up to 2 MB, base64; one file shared by every task of the request. */
    example_photo: z.strictObject({ content_base64: z.base64().max(MAX_PHOTO_BASE64) }).nullish(),
  })
  .meta({ id: "TaskCreate" });

const TaskCreated = z.object({ tasks: z.array(AdminTaskBody) }).meta({ id: "TaskCreated" });

const AdminTaskEdit = z
  .strictObject({
    description: TaskDescription.optional(),
    /** Not before today in the project's time zone. */
    due_date: CalendarDate.optional(),
    /** `cancelled` — cancel the task. */
    status: z.enum(["cancelled"]).optional(),
  })
  .refine(
    (b) => b.description !== undefined || b.due_date !== undefined || b.status !== undefined,
    { error: () => messages().tasks.editNeedsField },
  )
  .meta({ id: "AdminTaskEdit" });

const taskBody = (t: AdminTask) => ({
  id: t.id,
  outlet: {
    id: t.outlet.id,
    external_code: t.outlet.externalCode,
    name: t.outlet.name,
    address: t.outlet.address,
    city: t.outlet.city,
  },
  assignee: t.assignee,
  author: t.author,
  due_date: t.dueDate,
  description: t.description,
  photo_required: t.photoRequired,
  status: t.effectiveStatus,
  done_at: t.doneAt?.toISOString() ?? null,
  done_visit_id: t.doneVisitId,
  cancelled_at: t.cancelledAt?.toISOString() ?? null,
  has_example_photo: t.examplePhotoId !== null,
  created_at: t.createdAt.toISOString(),
});

const cardBody = (t: AdminTaskCard) => ({
  ...taskBody(t),
  example_photo_url: t.examplePhotoLink?.url ?? null,
  example_photo_deleted_at: t.examplePhotoDeletedAt?.toISOString() ?? null,
  results: t.results.map((r) => ({
    visit_id: r.visit.id,
    local_date: r.visit.localDate,
    started_at: r.visit.startedAt.toISOString(),
    received_at: r.visit.receivedAt.toISOString(),
    author: r.author,
    done: r.done,
    comment: r.comment,
    photos: r.photos.map((p) => taskPhotoBody(p, p.link)),
  })),
  can_change: t.canChange,
});

const refusals = {
  400: ErrorResponse,
  401: ErrorResponse,
  403: ErrorResponse,
  404: ErrorResponse,
};

const RIGHTS =
  "Platform admin and the Project admin — every task of the project; a supervisor — the tasks they set and those of their subtree (others — 404); the observer — 403.";

export function adminRoutes(service: TasksService, auth: Auth): FastifyPluginAsyncZod {
  return async (app) => {
    const signedIn = auth.guard("admin");

    app.get(
      "/projects/:projectId/tasks",
      {
        preHandler: signedIn,
        schema: {
          summary: "Tasks of a project, page by page",
          description: `Filters by status (expired is computed), assignee, outlet and due date. Latest due date first; next_cursor continues the list with the same filters. ${RIGHTS}`,
          params: ProjectParams,
          querystring: TaskListQuery,
          response: { 200: TaskPage, ...refusals },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await service.adminList(currentUser(request), request.params.projectId, {
          status: q.status,
          assigneeId: q.assignee_id,
          outletId: q.outlet_id,
          dueFrom: q.due_from,
          dueTo: q.due_to,
          cursor: q.cursor,
          limit: q.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return { tasks: result.value.tasks.map(taskBody), next_cursor: result.value.nextCursor };
      },
    );

    app.get(
      "/projects/:projectId/tasks/:taskId",
      {
        preHandler: signedIn,
        schema: {
          summary: "A task with a link to its example photo",
          description: RIGHTS,
          params: TaskParams,
          response: { 200: AdminTaskCardBody, ...refusals },
        },
      },
      async (request, reply) => {
        const { projectId, taskId } = request.params;
        const result = await service.adminGet(currentUser(request), projectId, taskId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return cardBody(result.value);
      },
    );

    app.get(
      "/projects/:projectId/task-assignees",
      {
        preHandler: signedIn,
        schema: {
          summary: "Who the user may set tasks to: active field workers and supervisors, by name",
          description:
            "Platform admin and the Project admin — everyone of the project; a supervisor — their subtree, themselves included; the observer — 403 (ADR-0057 п. 1).",
          params: ProjectParams,
          response: { 200: z.array(TaskAssignee), ...refusals },
        },
      },
      async (request, reply) => {
        const result = await service.adminAssignees(currentUser(request), request.params.projectId);
        if (!result.ok) return sendFailure(reply, result.reason);
        return result.value.flatMap((m) =>
          m.role === "field_worker" || m.role === "supervisor"
            ? [{ id: m.id, name: m.name, role: m.role }]
            : [],
        );
      },
    );

    app.get(
      "/projects/:projectId/task-outlets",
      {
        preHandler: signedIn,
        schema: {
          summary: "Active outlets a task can be set at, with their assignees, by code",
          description:
            "Platform admin and the Project admin — every active outlet; a supervisor — those assigned to their subtree; the observer — 403 (ADR-0057 п. 2).",
          params: ProjectParams,
          querystring: TaskOutletQuery,
          response: { 200: z.array(TaskTargetOutlet), ...refusals },
        },
      },
      async (request, reply) => {
        const q = request.query;
        const result = await service.adminOutlets(currentUser(request), request.params.projectId, {
          search: q.search,
          outletId: q.outlet_id,
          limit: q.limit,
        });
        if (!result.ok) return sendFailure(reply, result.reason);
        return result.value.map((o) => ({
          id: o.id,
          external_code: o.externalCode,
          name: o.name,
          address: o.address,
          city: o.city,
          assignee_ids: o.assigneeIds,
        }));
      },
    );

    app.post(
      "/projects/:projectId/tasks",
      {
        preHandler: signedIn,
        bodyLimit: MAX_PHOTO_BASE64 + 64 * 1024,
        schema: {
          summary:
            "Set tasks: one per outlet and assignee, with the same text, due date and example photo",
          description: `Platform admin and the Project admin — to any active field worker or supervisor of the project; a supervisor — to their subtree (otherwise 403); the observer — 403. A refused item — 400 with the message body/items/N/<field> …; nothing is written. No photo storage and an example photo — 503.`,
          params: ProjectParams,
          body: TaskCreate,
          response: { 201: TaskCreated, ...refusals, 503: ErrorResponse },
        },
      },
      async (request, reply) => {
        const b = request.body;
        const result = await service.adminCreate(
          currentUser(request),
          request.params.projectId,
          {
            items: b.items.map((i) => ({ outletId: i.outlet_id, assigneeId: i.assignee_id })),
            dueDate: b.due_date,
            description: b.description,
            photoRequired: b.photo_required,
            examplePhoto: b.example_photo
              ? Buffer.from(b.example_photo.content_base64, "base64")
              : undefined,
          },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason, result.message);
        return reply.code(201).send({ tasks: result.value.map(taskBody) });
      },
    );

    app.patch(
      "/projects/:projectId/tasks/:taskId",
      {
        preHandler: signedIn,
        schema: {
          summary: "Change the text or due date of a task, or cancel it",
          description: `The last change wins. A done task — 409; a cancelled one too, except cancelling it again. ${RIGHTS}`,
          params: TaskParams,
          body: AdminTaskEdit,
          response: { 200: AdminTaskCardBody, ...refusals, 409: ErrorResponse },
        },
      },
      async (request, reply) => {
        const { projectId, taskId } = request.params;
        const b = request.body;
        const user = currentUser(request);
        const result = await service.adminChange(
          user,
          projectId,
          taskId,
          { description: b.description, dueDate: b.due_date, cancel: b.status === "cancelled" },
          request.log,
        );
        if (!result.ok) return sendFailure(reply, result.reason, result.message);
        const card = await service.adminGet(user, projectId, taskId);
        if (!card.ok) return sendFailure(reply, card.reason);
        return cardBody(card.value);
      },
    );
  };
}
