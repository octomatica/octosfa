---
title: Orders of your team
roles: [supervisor]
routes: [/projects/$projectId/orders, /projects/$projectId/orders/$orderId]
order: 32
---

**Orders** in the side menu lists the orders your team has sent: yours and those of everyone below
you in the team. An order of someone outside your team does not open. The menu item is there while
orders are on in the project.

## Find an order

Filter by **Accepted from** and **Accepted to** (the day in the time zone of the project),
**Outlet** (code or name), **Employee** and **Transfer** (**Pending**, **Sent**, **Failed**,
**No connector**). **Prices changed** next to a sum means the server total differs from the one the
phone showed.

## The order card

Click the order number: the header, the **Lines** with the server prices, the **Totals**, the
**Final lines** from the accounting system and the **Transfer to the accounting system**. While the
connector of the project is **Webhook**, **Retry transfer** sends the order again.

## Excel

**Excel** prepares a file with the orders of the current filters — only your team's: the sheets
«Orders», «Lines» and «Parameters». Download it from the window or from **Exports** in the header.
