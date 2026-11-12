---
title: Orders
roles: [observer]
routes: [/projects/$projectId/orders, /projects/$projectId/orders/$orderId]
order: 35
---

**Orders** lists the orders of your project that the server has accepted, newest first. You see them
read only: nothing here changes an order or its transfer. The menu item is there while orders are on
in the project.

## Find an order

Filter by **Accepted from** and **Accepted to** (the day in the time zone of the project),
**Outlet** (code or name), **Employee** and **Transfer**. When the project hides staff names, every
name reads «Staff member» and there is no **Employee** filter.

## The order card and Excel

Click the order number to see the header, the lines, the totals, the final lines from the accounting
system and the transfer status. **Excel** prepares a file with the orders of the current filters
(the sheets «Orders», «Lines» and «Parameters»), with the same names as on the screen.
