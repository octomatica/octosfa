---
title: Outlets
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/outlets, /projects/$projectId/outlets/new, /projects/$projectId/outlets/$outletId]
order: 10
---

Outlets are the stores field workers visit. A field worker's phone gets only the outlets assigned
to them.

## Import outlets from a file

1. Open the project and go to **Outlets**.
2. In **Import outlets**, select **Download template** to get a file with the right columns.
3. Fill it in and save it as CSV (UTF-8) or XLSX. The first row holds the column names.
4. Choose the file in **Outlet file** and select **Import**.

Outlets are matched by `external_code`: a known code updates the outlet, a new code adds one. The
result shows how many outlets were created, updated and left unchanged. Columns that are not in the
template become **outlet attributes**, which visit templates can use in their conditions. To
deactivate an outlet, set `active` to `false`.

Rows with errors are listed with their row numbers; the other rows are imported. Fix the rows
listed and import the file again: outlets already imported are not duplicated.

The time zone of an outlet comes from the `timezone` column; if it is empty, from the coordinates;
without coordinates, the project's time zone is used.

The `public_name` column (**Public name** in the form) is the name of the outlet for customers, such
as the sign over the shop, kept for orders. It may be left empty.

## Add an outlet by hand

Select **New outlet**, fill in the outlet, its location and attributes, and select
**Create outlet**.

## Assign field workers

1. Find the outlets with the search (code, name, address or city). **Without field worker** shows
   only the outlets nobody visits yet.
2. Tick the outlets.
3. Choose a field worker and select **Assign field worker**, or select **Unassign**.

The field worker's phone gets the change with its next sync.

## The outlet card

Select an outlet code to open its card: the outlet's details, its **Assortment** (the SKU of each
list for this outlet), **Edit**, **Deactivate** or **Activate**, and **New task**, which sets a
[task](tasks.md) at this outlet. A deactivated outlet leaves field
workers' phones with their next sync; its visits stay in the reports.
