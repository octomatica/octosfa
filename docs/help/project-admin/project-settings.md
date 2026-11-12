---
title: Project settings
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/settings]
order: 70
---

**Settings** of a project hold what is not part of the visit template. Changes for the mobile app
reach field workers with their next sync; no new template version is needed.

## Mobile app

**Mark the rest: on shelf** — in a per-SKU block, one button answers "Yes" to the first question in
every unanswered row of the current filter, with a confirmation and 10 seconds to undo. Useful when
most SKU are on the shelf. Off by default.

## Corrections and reminder

Times are local to each outlet. Select **Save** after a change.

- **Correction window** — until when a field worker can correct a finished visit: until midnight of
  the visit day, or until a chosen hour of the next day. After that the visit is read-only. A
  corrected visit shows **Completed, corrected** in the visit list.
- **Reminder about visits not sent** — if visits are still waiting to be sent at this time, the phone
  reminds the field worker.

## Cancellation reasons

A field worker picks a reason when cancelling a started visit, for example "Outlet closed".

- In **New reason**, enter the name; the **Key** is filled in from it. Reports use the key, and it
  cannot change later. Select **Add reason**.
- **Rename** changes the name; the key stays.
- **Deactivate** stops offering a reason; visits that have it keep it. **Activate** offers it again.

## Reports

Which questions of the template the standard reports use. A question that is the only one of its
kind is chosen automatically; otherwise choose it and select **Save**.

- **Availability question** — a Yes/No question of a per-SKU block. "Availability (OOS)" shows the
  share of "No".
- **Shelf price question** — a money question of a per-SKU block. "Prices" shows the minimum, average
  and maximum.
- **Recommended price (SKU attribute)** — optional. With it, "Prices" also shows the deviation from
  the recommended price, %.
- **Promo period question** — a date range question. "Promo" shows outlets where the promo is on at
  the chosen date.

A report without its question says "This report is not set up yet.", and its home page tile says
**Choose the question in the settings**.

**Hide staff names from the client** — the client observer sees no Employee and Supervisor columns or
filters in reports, and "Staff member" instead of a name on photos and visits. Times and coordinates
of visits stay visible. Project admins and supervisors see everything as before. Off by default.

**Last price hint** — at a price question of a per-SKU block, the phone shows the last price entered
at this outlet in the last 90 days. Off by default.

## Photo retention

**Photo retention, months** — photo files are deleted this many months after upload, from 1 to 120
months; 12 by default. Visits, answers and report figures stay; a deleted photo shows as a grey plate
"Deleted by retention policy" with the date. The line below the field shows the next deletion.

- A **longer** term is saved at once and applies to all photos not deleted yet.
- A **shorter** term asks to confirm, with the number of photos and the day of their deletion. No
  photo is deleted earlier than 14 days from now, so a mistake can still be fixed. Select **Shorten
  retention** to confirm. Deleted photos cannot be restored.

The retention term is usually part of the agreement with the client. Before the first deletion the
project home shows a reminder: see [Projects and the project home](project-home.md).

## Messenger

Team chats in the mobile app and in the admin app. Messages are delivered only online; visits keep
working offline. Change the fields and select **Save**: they are saved together.

- **On** — the switch of the messenger. Off by default in a new project. Turned off, chats are hidden
  from everyone: the **Chats** tab and menu item disappear after the next sync. Messages are kept
  until their term and come back when the messenger is turned on again.
- **Keep messages, months** — from 1 to 120, 12 by default. An older message shows as "Message
  deleted".
- **Keep chat photos and files, months** — from 1 to 120, 3 by default, not longer than messages. A
  deleted file shows as a plate "Deleted by retention policy"; the text of its message stays until
  its own term.
- **Team chat of every supervisor** and the **“Announcements” channel** — the chats the server keeps
  by the org structure; both on by default. A chat turned off is hidden from everyone, its messages
  are kept until their term and come back when it is turned on. Direct chats and groups stay.

A **shorter** term asks to confirm, with the number of messages and files and the day of their
deletion, as for photos: nothing is deleted earlier than 14 days from now. Select **Shorten
retention** to confirm. Deleted messages and files cannot be restored.

## Location log

The app saves the coordinates it gets anyway — the start and finish of a visit, a photo, opening the
map — and the admin shows them on **Day map**. It never asks for the location in the background and
draws no track. Change the fields and select **Save**.

- **On** — off by default in every project. Before turning it on, tell the field workers: coordinates
  are their personal data, and the employer has to inform them. After their next sync the app shows
  them an explanation once. Turned off, phones stop saving points after their next sync, points
  waiting on the phones are not accepted, points already received are kept until their term and
  **Day map** is hidden.
- **Keep points, days** — from 7 to 365, 90 by default, counted from the measurement. A longer term
  applies at once. A **shorter** term asks to confirm: older points are deleted within an hour.
  Select **Shorten retention** to confirm. Deleted points cannot be restored.

## Orders

Field orders in the mobile app (taken in the field, sent to the office). Change the fields and
select **Save**; phones get the change with their next sync.

- **Orders on** — off by default. Field workers with **Can create orders** on their
  [card](users.md) then see the **Orders** tab and **Create order** at outlets with a contract;
  supervisors do not create orders. The switch also shows or hides [Orders](orders.md) in the side
  menu of the admin. Turned off, the tab and the buttons disappear at the next sync; accepted orders
  stay.
- **VAT rate**, % — required to turn orders on. Prices in the
  [order directories](order-directories.md) include VAT; a VAT rate set on a SKU wins over this one.
- **Order form on the phone**: **Price list can be changed**, **Warehouse can be changed** (on by
  default), **Discounts**, **Delivery method**, **Promos**. Off, the order takes the price list and
  the warehouse from the contract and has no discounts, delivery method or promo choice.
- **Connector** — has its own **Save**. **None**: orders stay in the admin; nothing is sent to the
  client's accounting system. **Webhook**: each accepted order is sent to the **Webhook address**
  (`https://`, no login in the address), signed with the webhook secret; failed sends are retried
  for 24 hours. The first save of the webhook issues the **webhook secret**: it is shown **only
  once**, select **Copy**, hand it to the client's system, then **Done**. The card then shows its
  first characters and when it was issued. **Replace secret** issues a new one and stops the old one
  at once. If the server has no secret key set up, the card says so: ask the operator; **None**
  still works.
- **API key** — the client's accounting system loads the order directories with this key instead of
  files. Select **Issue API key**: the key is shown **only once**, select **Copy** and hand it to the
  connector, then **Done**. The server keeps only its hash; the card shows the first characters of
  the key, when it was issued and last used. **Replace key** issues a new key and stops the old one
  at once; **Revoke key** stops it without a new one. Each request with the key is in the access log.
