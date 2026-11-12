---
title: Orders and the order card
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/orders, /projects/$projectId/orders/$orderId]
order: 92
---

**Orders** in the side menu (group «Field work») lists the orders the phones have sent and the server
has accepted, newest first. The menu item is there while orders are on in **Settings → Orders**.
Turning orders off hides the item but deletes nothing: the list still opens by a link, and once
orders are on again the item shows the orders accepted earlier.

## Find an order

- **Accepted from** and **Accepted to** — the day the server accepted the order, in the time zone of
  the project (it is shown under the filters).
- **Outlet** — part of the outlet's code or name.
- **Employee** — who sent the order.
- **Transfer** — **Pending**, **Sent**, **Failed** or **No connector** (the project had no connector
  when the order came).
- **Clear filters** shows every order again; **Load more** adds the next 50.

A sum marked **Prices changed** means the server priced the order by its own catalog and the total
differs from the one the phone showed. A failed transfer is marked too.

## The order card

Click the order number. The card shows the header (outlet, employee, when the phone created the
order and when the server accepted it, delivery date, contract, counterparty, warehouse, price list,
delivery method, promo, discount, comment), the **Lines** as sent with the server prices, the
**Totals** (with **Total on the phone** when prices changed), the **Final lines** the accounting
system returned, and the **Transfer to the accounting system**: status, attempts, the last error and
the next attempt.

## Retry the transfer

While the connector of the project is **Webhook**, the card has **Retry transfer**: the worker starts
a new series of attempts. The connector is set in [project settings](project-settings.md).

## Excel

**Excel** prepares a file with the orders of the current filters in the background: the sheet
«Orders» (one row per order), «Lines» (one row per line) and «Parameters». When it is ready, download
it from the window or from **Exports** in the header. Up to 1,000,000 rows per file.
