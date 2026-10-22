---
title: Frequently asked questions
roles: [platform_admin, project_admin, supervisor, observer]
order: 0
---

## Signing in

### I can't sign in. What should I check?

Check that you use the email your administrator gave you and that Caps Lock is off. After too
many attempts the sign-in is paused for a while: wait and try again. If it still fails, ask the
Project admin of your project to select **Reset password** on your user card and give you the new
password.

### Why do I see only some projects?

You see the projects where you have a role. Ask the Project admin of a project to add you to it.

## Importing files

### Which files can I import?

CSV in UTF-8 or XLSX, with the column names in the first row. Each import screen has
**Download template** with the right columns. See [Outlets](project-admin/outlets.md) for an
example.

### I imported the same file twice. Do I get duplicates?

No. Outlets and SKU are matched by `external_code`: a known code updates the record, a new code
adds one.
