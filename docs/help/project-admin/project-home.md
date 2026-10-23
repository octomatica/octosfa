---
title: Projects and the project home
roles: [platform_admin, project_admin]
routes: [/projects, /projects/$projectId]
order: 5
---

## Your projects

**Projects** in the top bar lists the projects where you have a role, with **Your role**, the
**Status** and the **Time zone** of each. The project name opens the project home.

A Platform admin finds projects under **Clients**, by client.

## The project menu

Every screen of a project has its menu on the left:

- **Overview** — **Home** and **Reports**.
- **Field work** — **Visits**, **Tasks** and **Rejected uploads**.
- **Setup** — **Visit plan**, **Outlets**, **Products**, **Product lists**, **Visit template**,
  **Users** and **Settings**.

The open screen is highlighted. The button next to the project name hides the menu, and the button
in its place shows it again; the browser remembers your choice. With several projects, the list at the top of the menu switches to
another project and opens its home page. The visit builder takes the whole window, so it has no
menu: **← Visit template** leads back.

## Set up a new project

A project works when it has, in this order:

1. [Outlets](outlets.md) — the stores to visit.
2. [Products](products.md) and [Product lists](product-lists.md) — the SKU to check, if visits
   ask about SKU.
3. The [visit template](visit-template.md) — the blocks and questions of a visit, published.
4. [Users](users.md) — field workers, supervisors, the client observer.
5. The outlets assigned to field workers, and the [visit plan](visit-plan.md).
6. [Project settings](project-settings.md) — the questions of the reports, correction window and
   photo retention.

A field worker's phone gets the outlets, the plan and the template with its next sync.

## The project home

The home page shows how the project goes this month:

- **Plan completion**, **OOS**, **Visits** and **Photos** — figures from the 1st of the month to
  today, with the change against the same days of the previous month. A tile opens its report for
  this month. A tile that says **Choose the question in the settings** needs a question chosen in
  [Project settings](project-settings.md), section **Reports**.
- **Visits by day** and **OOS by week** — charts; the title opens the report.
- **Needs attention** — staff with a planned visit today or yesterday who have not synced for more
  than 24 hours (or never), overdue tasks, and SKU whose OOS share grew by 10 percentage points or more over
  the last 7 days. Each row opens the report or the task behind it. **Show all** lists every row.

### Photo retention reminder

A yellow strip appears on the home page 3 months, 1 month and 2 weeks before photos of the project
are first deleted by the retention term, for example "1 240 photos taken before 15 Jan 2026 will be
deleted on 15 Jan 2027". **Change retention** opens the setting; **Dismiss** hides the strip until
the next reminder. See [Project settings](project-settings.md).

## Exports

**Exports** in the top bar of a project lists your Excel and photo files of the last 7 days. See
[Reports](reports.md).
