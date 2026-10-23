---
title: Project settings
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/settings]
order: 70
---

**Settings** of a project hold what is not part of the visit template. Changes for the mobile app
reach field workers with their next sync; no new template version is needed.

## Mobile app

**Mark the rest: on shelf** — in a per-SKU block, one button answers "Yes" to the first question in
every unanswered row of the current filter, with a confirmation and 10 seconds to undo. Useful when
most SKU are on the shelf. Off by default.

## Corrections and reminder

Times are local to each outlet. Select **Save** after a change.

- **Correction window** — until when a field worker can correct a finished visit: until midnight of
  the visit day, or until a chosen hour of the next day. After that the visit is read-only. A
  corrected visit shows **Completed, corrected** in the visit list.
- **Reminder about visits not sent** — if visits are still waiting to be sent at this time, the phone
  reminds the field worker.

## Cancellation reasons

A field worker picks a reason when cancelling a started visit, for example "Outlet closed".

- In **New reason**, enter the name; the **Key** is filled in from it. Reports use the key, and it
  cannot change later. Select **Add reason**.
- **Rename** changes the name; the key stays.
- **Deactivate** stops offering a reason; visits that have it keep it. **Activate** offers it again.

## Reports

Which questions of the template the standard reports use. A question that is the only one of its
kind is chosen automatically; otherwise choose it and select **Save**.

- **Availability question** — a Yes/No question of a per-SKU block. "Availability (OOS)" shows the
  share of "No".
- **Shelf price question** — a money question of a per-SKU block. "Prices" shows the minimum, average
  and maximum.
- **Recommended price (SKU attribute)** — optional. With it, "Prices" also shows the deviation from
  the recommended price, %.
- **Promo period question** — a date range question. "Promo" shows outlets where the promo is on at
  the chosen date.

A report without its question says "This report is not set up yet.", and its home page tile says
**Choose the question in the settings**.

**Hide staff names from the client** — the client observer sees no Employee and Supervisor columns or
filters in reports, and "Staff member" instead of a name on photos and visits. Times and coordinates
of visits stay visible. Project admins and supervisors see everything as before. Off by default.

**Last price hint** — at a price question of a per-SKU block, the phone shows the last price entered
at this outlet in the last 90 days. Off by default.

## Photo retention

**Photo retention, months** — photo files are deleted this many months after upload, from 1 to 120
months; 12 by default. Visits, answers and report figures stay; a deleted photo shows as a grey plate
"Deleted by retention policy" with the date. The line below the field shows the next deletion.

- A **longer** term is saved at once and applies to all photos not deleted yet.
- A **shorter** term asks to confirm, with the number of photos and the day of their deletion. No
  photo is deleted earlier than 14 days from now, so a mistake can still be fixed. Select **Shorten
  retention** to confirm. Deleted photos cannot be restored.

The retention term is usually part of the agreement with the client. Before the first deletion the
project home shows a reminder: see [Projects and the project home](project-home.md).
