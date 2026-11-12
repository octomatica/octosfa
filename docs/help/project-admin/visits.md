---
title: Visits and the visit card
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/visits, /projects/$projectId/visits/$visitId]
order: 90
---

**Visits** shows the visits the phones have sent: finished and cancelled. A visit appears after the
field worker's phone syncs it; a visit still in progress on the phone is not here yet.

## Find visits

Filter by the outlet's local date (**From**, **To**), **Employee**, **Status** (**Completed**,
**Cancelled**) and **Plan** (**Planned**, **Unplanned**). **Clear filters** shows all again. The
newest visits come first; **Load more** shows older ones.

Dates and times are local to each outlet. The columns:

- **Date**, **Start**, **End**, **Outlet**, **Employee**.
- **Plan** — **Planned** (from the visit plan) or **Unplanned**.
- **Duration** — with **too short** or **too long** when the visit is outside the limits of its
  template.
- **Geofence** — **Inside** or **Outside** the radius of the outlet when the visit started; empty
  without coordinates.
- **Coordinates** — where the visit started, with the GPS accuracy.
- **Status** — **Completed**, **Completed, corrected** or **Cancelled**.

Values to look at are highlighted.

## The visit card

Select an outlet to open the visit.

**Visit details** at the top: outlet and address, employee, local date, plan, status, start and
finish with their time zone and locations, the distance from the outlet, duration, template and
config version, the revision, when the server received the visit, and:

- **Device clock** — how far the phone's clock was from the server's. Over 10 minutes is flagged:
  check the times of the visit.
- **Outlet attributes at start** — the outlet attributes the app used for the conditions of the
  template, as they were at the start.
- For a cancelled visit — **Cancelled at**, **Cancellation reason** and the **Comment**. A cancelled
  visit has no answers.

Below are the answers by the blocks of the template, as on the phone: Yes/No, numbers with their
unit, money with the currency, dates, options. A per-SKU block is a table "SKU × question" with the
SKU the visit had. **Other answers** holds answers that do not fit a block of the template.

Photos show **Uploaded** or **Waiting for upload**: photos upload separately and may come later than
the visit. A photo from the phone's gallery is marked **From gallery, taken …** with its date. A photo
deleted by the retention term shows "Deleted by retention policy".

**Tasks** lists the results of tasks marked in this visit.

**Order** — **Order placed** with the numbers of the orders sent from this visit; select a number to
open the order. A visit without orders has no such line.

## Corrections

Within the correction window (see [Project settings](project-settings.md)) a field worker can
correct a finished visit. The card shows the latest revision, and **Revision** says when it was
corrected.

## Visits that did not arrive

A visit the server refused does not appear here: see [Rejected uploads](rejected-uploads.md).
