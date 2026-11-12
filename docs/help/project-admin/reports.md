---
title: Reports and exports
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/reports, /projects/$projectId/reports/$reportId]
order: 110
---

**Reports** lists the standard reports of the project. **Visible to the client** says whether the
client observer sees the report. Data of a visit appears in the reports within a minute after the
server accepts it.

| Report | What it shows | Client sees |
| --- | --- | --- |
| Plan completion | planned, done and missed visits by employee and day, plan completion %, cancelled visits by reason | yes |
| Availability (OOS) | out-of-stock share by SKU, chain and region, OOS by week | yes |
| Prices | shelf prices by SKU and chain: minimum, average, maximum, and the deviation from the recommended price | yes |
| Promo | outlets where the promo is on at the chosen date | yes |
| Photo report | the photos of the visits, as a feed | yes |
| Answers | every answer of the visits, one row per answer | yes |
| Orders | orders by employee, outlet and day: number and sum, the order sum, the lines of the orders (shown while orders are on in the project) | yes |
| Tasks | tasks by assignee: set, done, overdue, cancelled, completion % | no |
| Team activity | visits of each employee today: first and last visit, average duration, share outside the geofence, last sync | no |

A report that says "Not set up" (on its page: "This report is not set up yet.") needs a question chosen in [Project settings](project-settings.md),
section **Reports**: for example, which Yes/No question means availability.

## Work with a report

- **Period** — **Today**, **Last 7 days**, **Last 30 days**, **This month**, **Previous month** or
  **Custom dates** with **From** and **To**. "Promo" has a **Date** instead.
- **Filters** — by chain, region, outlet, SKU, employee and supervisor, where the report has them.
  A filter offers the values met in the visits of the period.
- A figure on top (KPI), then the main table, then charts.
- In a grouped table, **Expand** opens the rows of a group and **Collapse** closes them.
- A number of photos opens the photo report with the same filters.

The filters are part of the page address: copy the link to share the report exactly as you see it.
Dates are the local dates of the outlets.

If a report says it is too heavy, narrow the period or the filters.

## Orders

Shown in the list while orders are on in the project. **Orders by staff, outlet and day** — the
number and sum of orders; **Order sum** — their total; **Order lines** — every line: order number,
outlet, SKU, quantity and sum, the table that goes to Excel. The day of an order is the day the
server accepted it, in the project's time zone; the sums are those of the order cards.

## Photo report

A feed of photos, newest first, filtered by period, chain, outlet, SKU, employee and **Question**.
Each photo shows the outlet, employee, question, SKU and when it was taken. **From gallery** marks a
photo picked from the phone's gallery, **Old photo** — one taken before the day of the visit.
Select a photo to see it large; the arrow keys move between photos.

## Answers

One row per answer (a per-SKU question — one row per SKU): Date, Outlet, Chain, Region, Staff
member, Question, SKU, Value. Values are shown as in the visit card; a photo question shows the
number of photos with a link to the visit. Filter by period (up to 93 days), chain, region, outlet,
employee, question and SKU. The next 500 rows load when you scroll to the end of the table, or
with **Load more**.

## Excel and photo downloads

- **Excel** on a report saves all its tables and charts with the current filters, each on its own
  sheet.
- **Download photos** on the photo report saves the photos of the current filters as a ZIP file, up
  to 2000 photos.

The file is prepared in the background. A window shows the progress and **Download** when it is
ready. You can close the window: the file stays in **Exports** at the top of the page for 7 days. A
number on **Exports** shows files ready and not downloaded yet. A download link works for 24 hours;
select **Download** again for a new one.
