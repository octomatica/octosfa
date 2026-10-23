---
title: Rejected uploads
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/rejections]
order: 100
---

**Rejected uploads** lists the visit uploads the server refused, newest first, with the reason. The
phone does not retry a refused visit: retrying would not help. The field worker sees it as rejected
on the phone.

Filter by **Employee**. Times are in the project's time zone. Each row shows when it was received,
the employee, the outlet, the **Reason** and the **Details**, for example which answer did not pass
the checks.

Common reasons:

- **Outlet is not assigned and the template allows no unplanned visits** — assign the outlet or allow
  unplanned visits in the template.
- **Correction came after the edit window** — the field worker corrected a visit too late; the visit
  as first sent stays. See the correction window in [Project settings](project-settings.md).
- **Answers do not pass the checks of the template** — the details name the question (and the SKU).
  This usually means the phone runs an old app: ask the field worker to update it.
- **Upload is not readable (app error)** — report it to support with the time and the employee.

**Visit** shows whether the visit itself is in the admin. **Open visit** opens it, and for a refused
correction **Correction N · open visit** opens the visit as it was accepted before. **Not accepted**
means the visit never arrived.
