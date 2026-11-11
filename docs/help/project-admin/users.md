---
title: Users and roles
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/users, /projects/$projectId/users/$userId]
order: 60
---

Users of a project have one role in it:

| Role | Works in | Sees |
| --- | --- | --- |
| Field worker | the mobile app | their outlets, plan, tasks and visits |
| Supervisor | the mobile app and the admin | the visits, tasks and reports of their team; can visit outlets too |
| Observer | the admin | the client's view: the home page, reports and visits, read only |
| Project admin | the admin | everything in the project, sets it up |

A field worker or supervisor can have a **Supervisor**. A supervisor's team is everyone under them,
also under their supervisors.

## Add a user

1. Open the project and go to **Users**.
2. In **New user**, enter the **Email** and **Name**, choose the **Role** and, for a field worker or
   supervisor, the **Supervisor**. For a field worker who takes orders, tick **Can create orders**.
3. Select **Add user**.

A window shows the new user's password once. Select **Copy**, give the password to the user and
select **Done**. With the email and the password the user signs in to the app or the admin.

If the email already has an account (for example in another project), the user is added to this
project and keeps their password.

## Import users from a file

In **Import users**, select **Download template** for the columns `email`, `name`, `role`
(`field_worker`, `supervisor`, `observer`, `project_admin`), `supervisor_email` — a supervisor of
the project or of the same file — and `can_order` — `yes` or `no` (an empty cell is `no`):
**Can create orders**, only for field workers. Without the `can_order` column the flags stay.
Choose the CSV or XLSX file in **User file** and select **Import**. Up to 300 rows per file.

Users are matched by email: a known one is updated, a new one gets a password. The passwords of new
users are saved at once to a CSV file in your downloads. **This file is the only copy**: the
passwords are not shown again. **Download again** works while the page is open.

## Find a user

Search by name or email and filter by role, supervisor and status. A name opens the user's card.

## The user card

The card shows the email, role, supervisor and status, and lets you:

- **Reset password** — a new password replaces the old one and is shown once. The user is signed out
  on every phone and in the admin; visits not sent yet stay on the phone and go after signing in
  with the new password.
- **Deactivate** — the user can no longer sign in. The phone keeps uploading unsent visits for 7
  days; the visits, tasks and plan of the user stay. **Reactivate** lets them sign in again with the
  same password.
- **Remove from project** — for a Project admin or an observer: they lose access to this project.
- **Can create orders** — for a field worker: while orders are on in
  [Settings → Orders](project-settings.md), the app shows them the **Orders** tab and **Create
  order**; the change reaches the phone with its next sync. Another role turns the flag off.
- **Edit** — change the name, role or supervisor and select **Save**. A user whose role changed signs
  in again. When a supervisor stops being one, their direct reports move to the supervisor above, or
  are left without a supervisor.

You cannot deactivate yourself, remove yourself or change your own role.

### Devices

**Devices** lists the phones the user signed in on: model, OS, app version, last sign-in. **Revoke**
signs a lost or stolen phone out: it wipes its data at its next connection. Visits not sent from it
are lost; other phones are not touched.
