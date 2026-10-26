---
title: Day map
roles: [project_admin]
routes: [/projects/$projectId/day-map]
order: 87
---

**Day map** shows where a staff member was when they worked in the app on a day of the project. The
item appears under **Field work** while the **Location log** is on in the project settings; you see
every staff member of the project.

It is not a track. The app saves only the coordinates it gets anyway: the start and finish of a
visit, a photo in a visit or a task, and opening the map in the app. It never asks for the location
in the background, so there are no lines between the points and hours without points are normal.

## See a day

1. **Staff member**: choose the person.
2. **Day**: pick a date, or step with **Previous day** and **Next day**. The screen opens on today
   in the time zone of the project.

The map shows the points as numbered marks, the list on the right shows them by time:

- a filled circle — **Visit start**, a ring — **Visit finish**;
- an orange square — **Photo** (in a visit or a task);
- a grey square — **Map in the app**.

Select a row or a mark to pick the point: the other one is highlighted, and the circle around the
point shows its accuracy. The circle also appears when you point at a mark. **Open visit** opens the
visit of the point once the visit has reached the server.

## Time and accuracy

- The time is when the phone got the coordinates, corrected for a wrong clock on the phone, in the
  time zone of the project.
- **±25 m** is the accuracy the phone reported. Worse than 100 m, the row says **low accuracy**: the
  person may have been a block away.
- Points come with the phone's next sync. A phone that was offline all day sends them later, and the
  day fills in then.

## Who sees it

Project admins see every staff member, supervisors only their team. The client observer and the
Platform admin do not see **Day map**. Points are kept for the term set in the **Location log**
settings (90 days by default) and are then deleted. See [Project settings](project-settings.md).
