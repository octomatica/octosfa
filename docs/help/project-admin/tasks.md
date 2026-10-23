---
title: Tasks
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/tasks, /projects/$projectId/tasks/new, /projects/$projectId/tasks/$taskId]
order: 80
---

A task is a one-off job at an outlet, for example "Put the new promo display at the entrance". It
reaches the assignee's phone with their next sync and shows at the top of the visit to that outlet.
The assignee marks it done in a visit, with a photo if the task requires one.

## Set a task

1. Open the project and go to **Tasks**, then **New task**. On an outlet card, **New task** opens
   the form with that outlet already chosen.
2. Find outlets by code, name, address or city and select **Add** for each. Each outlet gets its own
   task.
3. Check the assignee of each outlet: by default, the field worker of the outlet. Choose another
   field worker or supervisor if needed.
4. Set the **Due date** — the last day, in the project's time zone. It cannot be in the past.
5. Write the **Task**: what to do at the outlet, up to 2000 characters.
6. Tick **Photo required** if the employee may mark the task done only with a photo.
7. Optionally add an **Example photo** (JPEG up to 2 MB) that shows how it should look.
8. Select **Set task** (or **Set N tasks**).

## The list of tasks

**Tasks** lists the tasks of the project, the latest due date first: due date, outlet, assignee,
task, status and who set it. Filter by **Status**, **Assignee**, **Outlet** and the due date
(**Due from**, **Due to**); **Clear filters** shows all again.

Statuses:

- **Open** — not done yet.
- **Overdue** — still open after its due date. It leaves the phone.
- **Done** — the assignee marked it done in a visit.
- **Cancelled** — cancelled in the admin.

Overdue tasks also show in **Needs attention** on the project home.

## The task card

Select the text of a task to open its card: the task, outlet and address, assignee, due date, status,
whether a photo is required, who set it and when, and the example photo.

**Result** lists each visit of the assignee that sent a result for this task: done or not, the time
of the visit, the comment and photos, and **Open visit**.

An open or overdue task can be changed:

- **Edit** — change the text or the due date. The employee gets the change with their next sync.
- **Cancel task** — the task leaves the employee's phone with their next sync. A cancelled task
  cannot be opened again.

A done or cancelled task cannot be changed.

Tasks also form the "Tasks" report: see [Reports](reports.md).
