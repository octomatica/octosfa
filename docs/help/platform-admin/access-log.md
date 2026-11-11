---
title: Access log
roles: [platform_admin]
routes: [/access-log]
order: 20
---

The access log records every request a Platform admin makes to the data of a client: who, when,
which client and project, and what operation. It answers a client who asks "who from your side
looked at our data?". Records are kept for 24 months.

Only Platform admins see this page. Clients do not see it in the admin: when a client asks, send
them a CSV statement.

## Find requests

Open **Access log** in the top bar and narrow the list:

- **Platform admin** — one admin, or **All admins**.
- **Client** — one client, or **All clients**.
- **From** and **To** — the days of the period. **To** cannot be before **From**.

The newest requests come first. Select **Load more** to see older ones.

Each row shows the **Time**, the **Platform admin**, the **Client**, the **Project**, the
**Operation** (the method and the kind of request, such as
`GET /api/admin/v1/projects/:projectId/visits`, without ids, filters or contents) and the **Status**
of the answer. Times on the screen are in your browser's time zone.

## Requests of connectors

A connector of a client's accounting system loads directories of orders with the API key of a
project. Each such request is recorded too: the column of the admin shows **API key sfa_…** with the
first characters of the key instead of a person, and the operation starts with `/api/connector/v1`,
such as `POST /api/connector/v1/projects/:projectId/directories/:directory`. Choosing one admin in
**Platform admin** hides these rows; choose **All admins** to see them. In the CSV their email is
empty.

## Send a statement to a client

1. Choose the client in **Client** and the period in **From** and **To**.
2. Select **Export CSV**.

The file has the same rows as the screen with the current filters. Times in the CSV are in UTC.

## What is recorded

Every request of a Platform admin that reached the data of a client is recorded, whether it reads or
changes something: opening reports, visits, outlets or users of a client's project, publishing a template
and so on. Not recorded:

- the list of clients and creating a client: that is our data about clients, not their data;
- requests of the client's own users;
- the download of a photo or an export file itself: the request that gave its link is recorded.

More than 100,000 rows do not fit into one CSV: narrow the period.
