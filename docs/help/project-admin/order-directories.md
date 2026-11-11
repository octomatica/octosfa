---
title: Order directories
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/order-directories]
order: 35
---

**Order directories** hold what field orders are made of: SKU groups, price lists and prices,
warehouses and stock, counterparties, contracts of outlets with their individual prices, promos and
days off of outlets. SKU and outlets themselves come from [Products](products.md) and
[Outlets](outlets.md). Phones get the directories with their next sync while orders are on in
[Settings → Orders](project-settings.md).

## Load a directory from a file

1. Open the project and go to **Order directories**.
2. Pick the tab: **SKU groups**, **Price lists**, **Warehouses**, **Counterparties**, **Contracts**,
   **Promos** or **Days off**.
3. In the import card, select **Download template** for the columns, fill in the CSV (UTF-8) or XLSX
   file, choose it and select **Import**.

Each row is found by its code (or by its pair of codes, as a price by price list and SKU), so the
same file again changes nothing. A row with an error is skipped and shown with its row number and
column; the other rows are loaded. A column left out of the file keeps the stored values;
`active` = `false` deactivates a row. Nothing is deleted: a deactivated row disappears from the
phones.

Load them in this order, so that every code is known: products and outlets, then groups, price
lists, warehouses and counterparties, then SKU of groups, prices, stock and contracts, then
individual prices, promos with their outlets and days off.

## Prices and stock are whole files

A file of prices is the whole price list: prices of a price list in the file that are missing from
it are deactivated, and the phones stop offering those SKU at that price. Stock works the same way
by warehouse. Price lists and warehouses that are not in the file are not touched. Drafts of orders
on the phones stay.

## Look through a directory

Each tab lists its rows with the code, name and status; search by code or name and filter by
status. **Prices** of a price list, **Stock** of a warehouse, **SKU** of a group, **Individual
prices** of a contract and **Outlets** of a promo open from a row.

## Load directories from the accounting system

Instead of files, the client's accounting system can load the same directories with the API key of
the project: see [Project settings](project-settings.md), **Orders**. The rules are the same as for
files.
