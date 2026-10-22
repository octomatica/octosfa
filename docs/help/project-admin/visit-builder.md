---
title: Visit builder
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/builder]
order: 45
---

The visit builder edits the draft of the [visit template](visit-template.md) on screen, without a
JSON file. Open it from **Open builder** on the Visit template screen or from **Visit builder** on
the project home.

The screen has three parts:

- **Structure** on the left — the templates, their blocks and questions as a tree.
- **Editor** in the middle — the fields of what is selected in the tree.
- **Preview** on the right — how the selected template looks on the phone.

Every change is saved to the draft automatically: the status at the top says **All changes saved.**,
**Saving…** or **Could not save** with **Retry**. Saving does not publish: select **Publish** when
the draft is ready.

## Build the structure

- **+ template** adds a template, **+ block** adds a block to a template, **+ question** adds a
  question to a block.
- Drag an item by its handle to change the order. Blocks move among blocks, questions among
  questions, also to another block of the same template.
- Select an item to edit it. **Delete template**, **Delete block** and **Delete question** are at the
  bottom of the editor.

## Template

- **Title** and **Key**.
- **Allow unplanned visits** — a field worker may start this visit at an outlet outside the plan.
- **GPS**: **Require GPS at the outlet** and **Geofence radius, m**. An outlet with its own radius
  uses it; other outlets use this radius, and 150 m if it is empty. A visit started outside the
  radius is marked **Outside** in the visit list.
- **Duration**: **At least, minutes** and **At most, minutes**. A visit outside these limits is
  flagged, not blocked.
- **Applies to** — conditions on outlet attributes, for example chain is Lidl. The phone offers the
  template only at outlets that match.
- **Visit config: all templates** — **Currency**, the ISO 4217 code (for example EUR) of all money
  questions of the project.

## Block

- **Title**, **Key** and **Required** (the visit cannot be finished without this block).
- **Questions are asked**: **Once per visit**, or **For each SKU of a list** — then choose the **SKU
  list** (see [Product lists](product-lists.md)) and, if needed, a **Product filter** on SKU
  attributes, for example brand is ours.
- **Show if…** — conditions for showing the block.

## Question

- **Text**, **Key**, **Type**, **Required** and **Hint** (shown under the question).
- Types: **Yes / No**, **Number**, **Money**, **Text**, **Single choice**, **Multiple choice**,
  **Photo**, **Date**, **Date range**.
- **Parameters** depend on the type: minimum and maximum, whole numbers only and the unit of a
  number; the maximum length of a text; how many options or photos to select; **Allow gallery** for
  photos; the earliest and latest date, as a date or as days from the visit day (`-30d`, `+7d`).
- **Options** of a choice question: each has a text and a key; **+ option** adds one, drag to
  reorder.
- **Show if…** — conditions for showing the question.

## Conditions

**Show if…** and **Applies to** use the same editor:

- **All of** or **Any of** — whether every condition must hold, or one is enough.
- **+ condition** adds a row: a **Source**, an **Operator** and a **Value**. Sources are
  **Earlier questions** of the template, **Outlet attributes** and, in a per-SKU block, **SKU
  attributes**.
- **+ group** adds a nested group with its own All of / Any of, up to three levels.
- **In words** shows the condition as a sentence to check it.

A condition reads only questions above it. If you move or delete a question that a condition reads,
the builder warns **This change breaks conditions** and offers **Undo** or **Keep the change**; the
broken conditions are then errors at publishing.

## Preview

The preview shows the selected template as the phone would. Choose a **Test outlet** to see which
SKU of its assortment a per-SKU block asks about and how conditions on outlet attributes work. Fill
in answers to check conditions on earlier questions.

## Import and export

**Import JSON** replaces the draft with a file; **Export JSON** saves the draft as a file.
**Revert changes** makes the draft equal to the current version again.

If the draft is not a template the builder can open, export it, fix the JSON file and import it.
