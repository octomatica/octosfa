---
title: Visit template, draft and publishing
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/template]
order: 40
---

The visit template says what a field worker does in a visit: its blocks and questions, which
outlets and SKU they apply to, and the rules of the visit (GPS, duration, unplanned visits). A
project can have several templates, for example one for supermarkets and one for kiosks; together
they make the project's visit config.

Changes are made in a **draft**. The phones keep working on the current version until you publish
the draft as the next version.

## The Visit template screen

**Visit template** shows the **Current version** and when it was published, the **Draft** and the
**History** of versions. **Download JSON** saves any published version as a file.

In **Draft**:

- **Open builder** — edit the draft on screen: see [Visit builder](visit-builder.md).
- **Upload to draft** — put a JSON file, chosen in **Template file (JSON)**, into the draft. It
  replaces the whole draft.
- **Publish** — make the draft the next version.
- **Revert changes** — make the draft equal to the current version again.
- **Download draft** — save the draft as a JSON file.

## Publish

Select **Publish**. The server checks the whole draft first:

- If something is wrong, nothing is published and **Errors** lists each problem with **Where** it is
  in the template. Fix them and publish again.
- If the draft is fine, it becomes the current version. The result lists the changes against the
  previous version: templates, blocks and questions added, removed or changed.

Field workers' phones get the new version with their next sync. A visit keeps the version it
started with.

After publishing you may see:

- **Outdated devices** — phones whose app is too old to understand the new version. They keep
  working on the previous version until the app is updated.
- A warning that rules of the visit plan name a template the new version no longer has, with
  **Open the visit plan**. Those visits show **No visit form** in the plan until you fix the rules.

## Keys and published questions

Every template, block, question and option has a **key**. Reports and conditions use keys, so once
a version with a key is published:

- the key cannot change;
- the type of a published question cannot change. A new meaning needs a new question with a new key.

Removing a question from the template does not remove its answers from the reports.

## Two admins at once

The draft is shared. If another admin saved the draft after you opened it, your save is refused
with **Another admin saved the draft**. Select **Load current draft** to continue from their version,
or **Download my file** to keep your version as a file.
