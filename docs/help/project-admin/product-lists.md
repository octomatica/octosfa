---
title: Product lists and the assortment matrix
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/product-lists]
order: 30
---

A product list says which SKU a visit asks about. A block of the visit template that asks its
questions **For each SKU of a list** names the list by its key.

There are two kinds of lists:

- **Static list** — the same SKU for every outlet.
- **Assortment matrix** — each outlet gets its own SKU, by outlet code or by outlet attributes such
  as chain, region or channel.

The kind of a list does not change later.

## Create a list

1. Open the project and go to **Product lists**.
2. In **New list**, enter the **Key** (what the visit template refers to), the **List name** and
   the **Kind**.
3. Select **Create list**. The new list opens below.

## Fill a static list

In **Import list SKU**, choose a CSV (UTF-8) or XLSX file with the column `product_code` and select
**Import**. **Download template** gives an example. A new file replaces all SKU of the list.

## Fill an assortment matrix

In **Import matrix rules**, choose a file where each row is one rule: a `product_code` and either
an `outlet_code` or outlet attributes (`city`, `region`, `chain`, `channel` and the extra outlet
columns). An empty cell matches any value, so a row with only `chain` = `Lidl` gives the SKU to every
Lidl outlet. A new file replaces all rules of the list.

The result shows how many rules were read and how many outlet × SKU pairs were added and removed.
The rules of a list are shown below it; **Outlets** says whom each rule picks.

## What the phone gets

The phone gets each outlet's assortment with its next sync. A visit keeps the SKU it had when it
started, even if the list changes later in the day. The SKU of a list at one outlet are shown in
**Assortment** on the outlet card (see [Outlets](outlets.md)).
