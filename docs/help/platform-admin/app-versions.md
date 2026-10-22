---
title: App versions
roles: [platform_admin]
routes: [/app-versions]
order: 30
---

**App versions** in the top menu lists every release of the mobile app, newest first. Phones of
every client read it: the latest released version shows on them as **Update available**, and an
app older than the **Minimum supported** version stops starting new visits until it is updated.

## Read the table

- **Version** — the version and its build, with the badges **Latest** (the highest released
  version) and **Minimum supported**.
- **Status** — **Testing** (testers only), **Released** (out to users) or **Withdrawn** (pulled
  back). Releases are never deleted: withdraw a release instead.
- **Notes** — what changed for users; the first line is shown, **More** opens the rest.
- **Devices on this version** — phones in use in every project with this version, any build. A
  phone is in use when it belongs to a field worker or supervisor, is signed in and not revoked.

A yellow box above the table lists the projects with phones older than the minimum, by client.
**Users and their devices** opens the users of the project: each user's page shows their phones
and app versions.

## Add a release

1. Select **Add release**.
2. Fill in **Version** (`MAJOR.MINOR.PATCH`, e.g. `1.2.0`, as the tag `mobile/v1.2.0`) and
   **Build** (the build number of the app).
3. Choose the **Platforms**, the **Status** and the **Release date**. A released version needs its
   date.
4. Write the **Release notes** in English, in Markdown: phones and admins read them.
5. Select **Add release**.

A version or a build can be used only once.

## Mark the minimum supported version

1. Select **Edit** on a released version.
2. Check **Minimum supported** and select **Save**.
3. The admin shows how many phones in use are older than this version. Select
   **Yes, make … the minimum** to confirm.

Only one version is the minimum: marking another takes the mark off the previous one. Phones older
than the minimum first send everything they have, then ask to update the app; until then, they
cannot start new visits. To roll the minimum back, uncheck **Minimum supported**. To change the status of
the minimum supported version, uncheck **Minimum supported** first: older apps then start visits
again.

Phones learn about a new latest or minimum version at their next sync.
