---
title: Products (SKU)
roles: [platform_admin, project_admin]
routes: [/projects/$projectId/products]
order: 20
---

Products are the SKU that visits ask about: availability, price, facings and so on. A SKU is
checked in a visit only through a [product list](product-lists.md) that a block of the visit
template uses.

## Import products from a file

1. Open the project and go to **Products**.
2. In **Import products**, select **Download template** to get a file with the right columns:
   `external_code`, `name`, `brand`, `category`, `weight_kg`, `vat_rate`, `active`, `volume`.
3. Fill it in and save it as CSV (UTF-8) or XLSX, up to 10 MB. The first row holds the column
   names.
4. Choose the file in **Product file** and select **Import**.

SKU are matched by `external_code`: a known code updates the SKU, a new code adds one. The result
shows how many SKU were created, updated and left unchanged; rows with errors are listed with their
row numbers, and the other rows are imported.

- Columns that are not in the template become **SKU attributes**. Templates can filter SKU by them
  (for example, show only one brand) and reports can use them. An empty cell clears the value.
- The phone shows the volume of a SKU from the `volume` column, in lowercase.
- `weight_kg` is the weight of one unit in kg (up to 3 decimals, empty — 0), `vat_rate` is the VAT
  rate in % (from 0 to below 100, up to 2 decimals; empty — the rate of the project). Orders use
  them for the order weight and VAT.
- A column missing from the file leaves its values as they are.
- To deactivate a SKU, set `active` to `false`. SKU are never deleted. A deactivated SKU is not asked
  about in new visits after the phone's next sync; its answers stay in the reports.

## Find a SKU

Search by code or name, or choose a **Brand** or **Category**. The list shows the code, name, brand,
category, attributes and status of each SKU.

SKU are not edited one by one in the admin: change the file and import it again.
