---
title: Reports of your team
roles: [supervisor]
routes: [/projects/$projectId/reports, /projects/$projectId/reports/$reportId]
order: 40
---

The reports show your team only. Data of a visit appears within a minute after the server accepts
it.

| Report | What it shows |
| --- | --- |
| Plan completion | planned, done and missed visits by employee and day, cancelled visits by reason |
| Availability (OOS) | out-of-stock share by SKU, chain and region |
| Prices | shelf prices by SKU and chain |
| Promo | outlets where the promo is on at the chosen date |
| Photo report | the photos of the visits, as a feed |
| Answers | every answer of the visits, one row per answer |
| Orders | orders by employee, outlet and day: number and sum, the order sum, the lines of the orders (shown while orders are on in the project) |
| Tasks | tasks by assignee: set, done, overdue, cancelled |
| Team activity | visits of each employee today: first and last visit, average duration, outside the geofence, last sync |

**Team activity** with **Today** is the quickest way to see who is working now.

## Work with a report

- Choose the **Period**, or **Custom dates**. "Answers" takes up to 93 days.
- Filter by chain, region, outlet, SKU, employee and supervisor, where the report has them.
- In a grouped table, **Expand** opens the rows of a group.
- A number of photos opens the photo report with the same filters.
- Copy the page address to share the report with the same filters.

A report that says it is not set up needs a question chosen by the Project admin in the project
settings.

## Orders

Shown in the list while orders are on in the project. **Orders by staff, outlet and day** — the
number and sum of orders; **Order sum** — their total; **Order lines** — every line: order number,
outlet, SKU, quantity and sum, the table that goes to Excel. The day of an order is the day the
server accepted it, in the project's time zone; the sums are those of the order cards.

## Downloads

**Excel** saves the report with the current filters; **Download photos** on the photo report saves
the photos as a ZIP file. The file is prepared in the background and stays in **Exports** at the top
of the page for 7 days.
