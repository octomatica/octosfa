---
title: Visits of your team
roles: [supervisor]
routes: [/projects/$projectId/visits, /projects/$projectId/visits/$visitId, /projects/$projectId/rejections]
order: 30
---

## Visits

**Visits** shows the finished and cancelled visits of your team, after their phones sync them.
Filter by the outlet's local date, **Employee**, **Status** and **Plan**. Dates and times are local
to each outlet.

What to look at:

- **Duration** with **too short** or **too long** — outside the limits of the template.
- **Geofence: Outside** — the visit started away from the outlet.
- **Unplanned** — a visit outside the plan.
- **Completed, corrected** — the field worker corrected the visit after finishing it.

Select an outlet to open the visit card: details (times, locations, distance from the outlet, device
clock), the answers by the blocks of the template, photos (**Uploaded** or **Waiting for upload**)
and the results of tasks. A cancelled visit shows its reason and comment. **Order placed** lists the
numbers of the orders sent from the visit, each opens the order.

**Device clock** is flagged when the phone's clock was more than 10 minutes off: the times of the
visit may be wrong.

## Rejected uploads

**Rejected uploads** lists visits of your team the server refused, with the reason. The phone does
not retry them. Typical cases:

- **Outlet is not assigned and the template allows no unplanned visits** — ask the Project admin to
  assign the outlet.
- **Correction came after the edit window** — the correction was too late; the first version of the
  visit stays.
- **Answers do not pass the checks of the template** — usually an old app: ask the field worker to
  update it.
