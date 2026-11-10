<a id="en"></a>

# Feature Specification: Field Orders (Pre-orders)

> **Languages:** [English (canonical, for implementing agents)](#en) · [Русская версия (для людей)](#ru).
> If the two versions differ, the English one wins.

> **Audience:** an engineer or AI agent implementing this feature in a *different* application, with its own backend, architecture, data model and offline system.
> **Nature:** business-level and implementation-agnostic. Names of entities, fields and screens are descriptive, not prescriptive. Map them onto your own model.
> **Source:** reverse-engineered from the reference implementation (Field First mobile app). Where the reference behaves oddly, the spec states the *intended* behavior; deviations are listed for information in [§16 Known issues](#16-known-issues-in-the-reference-implementation-do-not-copy).
>
> **Delegated to the target team:** connectivity handling, data synchronization, caching, offline storage and deferred delivery of orders. This spec states only the **business outcomes** those mechanisms must achieve (§5.3, §5.4, §12.3). It never prescribes how.
>
> Keywords **MUST**, **SHOULD**, **MAY** follow RFC 2119.

---

## Table of contents

1. [Purpose and scope](#1-purpose-and-scope)
2. [Glossary](#2-glossary)
3. [Actors, availability and entry points](#3-actors-availability-and-entry-points)
4. [Configuration options](#4-configuration-options)
5. [Reference data](#5-reference-data)
6. [Order draft lifecycle](#6-order-draft-lifecycle)
7. [Order details (requisites)](#7-order-details-requisites)
8. [Price type resolution](#8-price-type-resolution)
9. [Product catalog: browse, search, filter, pick](#9-product-catalog-browse-search-filter-pick)
10. [Draft screen](#10-draft-screen)
11. [Calculations](#11-calculations)
12. [Sending](#12-sending)
13. [Orders list](#13-orders-list)
14. [Order document (PDF)](#14-order-document-pdf)
15. [Related features (integration points)](#15-related-features-integration-points)
16. [Known issues in the reference implementation (do not copy)](#16-known-issues-in-the-reference-implementation-do-not-copy)
17. [Out of scope / placeholders](#17-out-of-scope--placeholders)
18. [Backend capabilities required](#18-backend-capabilities-required)
19. [User-facing messages](#19-user-facing-messages)
20. [Acceptance criteria](#20-acceptance-criteria)

---

## 1. Purpose and scope

Field sales representatives visit retail stores (points of sale). During or outside a visit, a rep composes a **pre-order** for a store and submits it to the back office.

The rep:

- picks a contract, warehouse, price type and delivery date;
- picks products from the catalog and sees price and warehouse stock.

The back office prices, confirms and fulfills the order. The rep can then view previously submitted orders and produce a PDF document of any order or draft.

Reps work in the field, where connectivity is unreliable. How the target app copes with that is its own decision. The business requirements are in §5.3 (data available to compose orders) and §12.3 (no submitted order is lost or duplicated).

**In scope:**

- Reference data: product catalog, prices, stock, contracts.
- Order drafts: one per store.
- Order details (requisites).
- Product picking with filters.
- Discounts.
- Submission.
- Orders list.
- Order PDF.

**Out of scope:** back-office processing, order statuses beyond "submitted", editing or cancelling submitted orders.

---

## 2. Glossary

| Term | Meaning |
|---|---|
| **Store** | A retail point of sale the rep serves. Has a name, public name, code, address, coordinates and days off. Exists already in the target app. |
| **Rep (worker)** | The signed-in user creating orders. |
| **Product** | A sellable item (SKU). Has a name, code (article), external id, weight, group memberships, prices and stock per warehouse. |
| **Product group** | A node in a category tree of unlimited depth. A product may belong to several groups. |
| **Price type** | A named price list, e.g. "Wholesale" or "Retail". A product has at most one price per price type. |
| **Price** | Unit price of a product under a price type, in RUB, **VAT included**. |
| **Warehouse (stock)** | A warehouse goods ship from. |
| **Stock remain** | Available whole quantity of a product at a warehouse. At most one record per product × warehouse. |
| **Counterparty (partner)** | The legal entity the store's contract is with. |
| **Contract** | An agreement between the supplier and a counterparty for a store. It has a name, an active flag, a default price type, an optional default warehouse, a counterparty and a list of individual prices. A store has 0..N contracts. |
| **Individual price** | Per-contract rule: "for product X (or every product in group G), use price type P". It overrides the price **type**, not the amount. |
| **Order draft** | An editable, unsent order. **At most one per store.** |
| **Order line** | One product in a draft: product, quantity, the line's own price type, and an optional line discount. At most one line per product. |
| **Requisites / Order details** | Header fields of a draft: contract, warehouse, price type, delivery date, delivery method, discount, promotion, comment. |
| **Pending draft** | A draft the rep has sent, whose acceptance the backend has not yet confirmed, for example because it could not be reached. It waits to be delivered. |
| **Submitted (sent) order** | An order accepted by the backend. The draft no longer exists. |
| **Pre-order items / final items** | A submitted order has the lines the rep sent (**pre-order**). It may later have the lines the back office confirmed (**final**). |
| **Promo action** | A named, dated promotion available for a store. |
| **Delivery method** | Shipment (supplier delivers) or Pickup (customer collects). |
| **Unavailable line** | A draft line whose product, or whose price under the line's price type, no longer exists in the current catalog (after a catalog update). See R-DATA-7. |

> **Non-normative values.** Field names, option key spellings and quoted UI texts are hints from the reference app. Map them freely.

---

## 3. Actors, availability and entry points

### 3.1 Availability

| Capability | Condition |
|---|---|
| See the **Orders** entry (orders list) on the home/dashboard | User-level setting "orders enabled" is on. |
| See **Create order** for a store | The store has **≥ 1 contract** AND the user has the role/permission "can create orders". |

### 3.2 Entry points

| From | Action | Result |
|---|---|---|
| Home/dashboard | "Orders" | Orders list (§13). |
| Store list / store map, store actions sheet | "Create order" | Opens the draft for that store (creates it if needed). |
| Inside an active visit, visit actions sheet | "Create order" | Same as above. |
| Orders list → Drafts section | Tap a row | Opens that store's draft. |
| Orders list → Sent section | Open an order | Order details (§13.3). |

A draft is keyed by store only. It is **not** tied to a visit, and several visits to the same store share one draft.

---

## 4. Configuration options

These options are per tenant/project. The target app MUST support each as a switch, with the listed default.

| Option | Default | When ON | When OFF |
|---|---|---|---|
| `allowPriceTypeEdit` | off | Rep may pick the order price type, and a price type per line. | Price type comes from the selected contract and is read-only. A contract is auto-selected (§7.3). |
| `allowStockEdit` | **on** | Rep may pick the warehouse. | Warehouse comes from the contract's default warehouse and is read-only. A contract is auto-selected. |
| `discountEdit` | off | Order-level and per-line discounts are editable and shown, including in the PDF. | No discount inputs or labels. Discounts are neither applied nor sent. |
| `deliveryTypeEnabled` | off | Delivery method is shown and **required**. Default is Shipment. It is sent with the order and shown in the PDF. | Delivery method is hidden, never required and never sent. |
| `promoActionsEnabled` | off | Rep picks one of the store's promo actions. | Rep ticks a yes/no "Promotion participation" checkbox. |

**Option changes with existing drafts.** Options are evaluated at use time. A stored value whose option is now off is ignored: it is not shown, not applied in calculations, not sent, and not required. This covers a discount, a delivery method and a promo action.

Constants:

- **VAT rate 22%**, prices VAT-inclusive.
- **Currency RUB**, 2 decimals (kopecks).

The target app SHOULD make these constants configurable.

---

## 5. Reference data

### 5.1 Two kinds

| Kind | Content | Scope | Refreshed |
|---|---|---|---|
| **A. Catalog** | Products (with prices per price type, stock per warehouse, group links), product group tree, price types, warehouses | Per user/tenant. Same for all stores. | Kept current by the target app (§5.3) |
| **B. Store order data** | Contracts (with individual prices), promo actions, store days off | Per store | Used on the Details screen (§5.4, §7.2) |

### 5.2 Catalog attributes (business meaning)

- **Product:** id, name, code (article, may be absent), external id (accounting-system id, may be absent), weight in kg (0 if absent), list of prices, list of stock remains, list of group ids.
- **Price:** price type id and unit price (VAT incl.).
- **Stock remain:** warehouse id and integer amount.
- **Group:** id, name, parent group id (null for root), sort index (nullable).
- **Price type:** id, external id, name.
- **Warehouse:** id, name.

Not modelled, and therefore absent from the feature: pack size / multiplicity, minimum order quantity, unit of measure (always "pcs"), per-product VAT, product active flag.

### 5.3 Catalog availability requirements

How the catalog is obtained, stored, refreshed and kept available without connectivity is the target team's decision. It MUST achieve these outcomes:

1. **R-DATA-1.** Whenever the rep opens a draft, the catalog is available to compose the order, including in typical field conditions with poor or no connectivity.
2. **R-DATA-2.** If no catalog is available at all, the draft screen shows an explanatory state ("Order data is not available right now") instead of the draft content. The target app MAY offer a way to obtain the data.
3. **R-DATA-3.** Order lines store **no price**. A line's price is always read from the current catalog. When the catalog changes while the open draft already has lines, the app MUST show an alert: title "Attention", text "Product prices have been updated. Please check the data in your order drafts."
4. **R-DATA-4.** Catalog changes MUST NOT delete drafts, pending ones included.
5. **R-DATA-5.** Items removed on the server (products, stock records, warehouses) disappear from the catalog the rep sees.
6. **R-DATA-6.** A malformed item, such as a price referencing an unknown price type, SHOULD be skipped and logged. It MUST NOT invalidate the whole catalog.
7. **R-DATA-7.** After a catalog change, a line can become **unavailable**: its product is gone, or the product has no price under the line's price type.
    - The line shows price and sum as not available, with an "Unavailable" marker.
    - Its sum is excluded from totals.
    - Send is not possible while any unavailable line exists. The rep must re-pick a price type for the line or delete it.
    - A pending draft with unavailable lines is not delivered (§12.3, P3).
    - The draft PDF lists the line without price and sum.

    A line whose stock record disappeared is **not** unavailable. It counts as stock 0, which puts it in the "Out of stock" group (§10).

### 5.4 Store order data requirements

How the store's order data is obtained, stored and kept available is the target team's decision. It MUST achieve these outcomes:

- **R-STORE-1.** The Details screen works with the store's order data (contracts, individual prices, promo actions, days off). If that data is not available, the screen shows "Store data is not available right now", and the rep cannot pick a contract, a delivery date or a promo action.
- **R-STORE-2.** The data the rep sees for a store is complete and consistent: contracts, individual prices or promo actions removed on the server disappear, and nothing from an older version is mixed in.
- **R-STORE-3.** Individual prices are needed for price type resolution (§8).

---

## 6. Order draft lifecycle

### 6.1 States

Transitions:

| From | Event | To |
|---|---|---|
| (none) | Rep opens "Create order" for a store, or taps its draft | Draft |
| Draft | Rep presses Send | Sending |
| Sending | Backend accepts | Sent |
| Sending | Backend rejects definitively | Draft (Rejected) |
| Sending | Backend not reached, or outcome unknown | Pending |
| Pending | Delivered later and accepted | Sent |
| Pending | Delivered later and rejected | Draft (Rejected) |
| Pending | Rep presses Send | Sending |
| Draft (Rejected) | Rep fixes and presses Send | Sending |
| Draft, Pending, Draft (Rejected) | Rep deletes, or "Delete all drafts" | Deleted |

| State | Meaning |
|---|---|
| **Draft** | Unsent and editable. Every change is kept immediately: there is no "save" button, and drafts survive app restarts. |
| **Sending** | A submission is in progress. The draft cannot be edited or sent again until the outcome is known. |
| **Pending** | The rep pressed Send, but the backend has not confirmed acceptance. The order MUST NOT be lost: it survives app restarts and is delivered later. When and how is the target team's decision (§12.3). It stays editable, and its latest content is what gets delivered. It shows a "pending" marker. |
| **Sent** | Backend accepted it. The draft and **all draft-scoped data** are deleted. |
| **Deleted** | Removed by the rep. Same cleanup as Sent. |
| **Rejected** (sub-state of Draft) | The backend definitively rejected the last submission. The draft stores the error, which is shown on the draft and in the Drafts list until the next send. |

### 6.2 Creation

On first open for a store, a draft is created with:

- a snapshot of the store (id, name, public name, address, code, coordinates);
- the store's **last used contract** and **last used warehouse** as hints from the store record (used for prefill, §7.1);
- the store's contracts;
- all requisites empty, promotion = no.

### 6.3 Readiness ("details complete")

A draft is **ready** when all of these are set:

- contract,
- warehouse,
- price type,
- delivery date,
- delivery method, **only if** `deliveryTypeEnabled`.

A stored delivery date that is now earlier than the earliest selectable date (§7.4) still counts as set. The Details screen highlights it with "Delivery date must be in the future". **Sendable** additionally requires the date to be valid.

Readiness gates:

| Action | Requires |
|---|---|
| Open product catalog ("+") | ready |
| PDF | ready |
| Send | ready AND ≥ 1 line AND valid delivery date AND no unavailable lines |

If the rep tries to open the catalog or the PDF of a non-ready draft, show "Order details are not filled in".

### 6.4 Deletion

- **Single draft:** deleting a draft, from the draft or from the Drafts list, asks for confirmation: "Are you sure you want to delete the order draft?". On success, show "Order draft deleted".
- **All drafts:** "Delete all drafts" asks "Are you sure you want to delete all order drafts?".
  - If any drafts are pending, the confirmation MUST add: "{n} of them are waiting to be sent and will be lost."
  - It removes drafts only. It MUST NOT touch the catalog.

**Drafts outside current permissions.** If a store loses all contracts, or the user loses "can create orders", existing drafts stay listed and can be opened, viewed and deleted. Send is still attempted, and the backend decides.

---

## 7. Order details (requisites)

> Screen layout, navigation, controls and visual design are the target team's decision. This section lists only what the rep must be able to see and do, and the rules that apply.

| Field | Editable | Rules |
|---|---|---|
| Store | no | Store name. |
| Counterparty | no | Derived from the selected contract. |
| Contract | yes | One of the store's active contracts (§7.3). |
| Warehouse | only if `allowStockEdit` | Any warehouse; otherwise taken from the contract. |
| Delivery date | yes | §7.4. |
| Delivery method | only if `deliveryTypeEnabled` | Shipment or Pickup. |
| Delivery address | no | Store address. |
| Price type | only if `allowPriceTypeEdit` | Any price type; otherwise taken from the contract. |
| Order discount | only if `discountEdit` | §11.3. |
| Promotion | yes | `promoActionsEnabled` on: one of the store's promo actions valid today, or none. Off: yes/no "participates in promotion". |
| Comment | yes | Free text, trimmed; whitespace-only counts as empty. The length limit is set by the backend. |

Every change is kept immediately. If a change cannot be saved, the previous value stays and the rep sees "Failed to save changes".

### 7.1 Prefill on opening details

Only fields that are still empty are filled:

1. **Contract:** set to the store's last used contract, if it is among the store's contracts.
2. **Price type:** set to that contract's default price type, if it exists in the catalog.
3. **Warehouse:** set to the store's last used warehouse, if it exists in the catalog.
4. **Delivery method:** set to Shipment, if `deliveryTypeEnabled` is on.

There are **no defaults** for delivery date, comment, discount or promotion.

### 7.2 Use of store order data

The Details screen, the contract picker, the delivery date picker (days off) and the promo-action picker use the store's order data (§5.4). It SHOULD be as current as the target app can provide when the rep edits details. Contract-driven rules (§7.3) are re-applied whenever that data changes.

### 7.3 Contract-driven rules

Every "set from contract" rule below applies only if the target price type or warehouse exists in the catalog. Otherwise the current value is kept.

- **On selecting a contract:**
  - fill price type from the contract's default, if price type is empty;
  - fill warehouse from the contract's default warehouse, if warehouse is empty and the contract has a default.
- **Locked fields.** If `allowPriceTypeEdit` is off, price type is **always overwritten** from the contract. If `allowStockEdit` is off, warehouse is **always overwritten** from the contract. If the contract's price type or warehouse is unknown in the catalog, keep the current value.
- **Auto-select.** Runs whenever the store's order data changes or the Details screen opens, and only when either option above is off.
  - If no contract is selected, auto-select the **first** active store contract and apply the locked-field rules.
  - If a contract is selected and still exists, apply the rules without changing the contract.
  - If the store has no contracts, show "This store has no contracts. An order can't be created." The rep cannot proceed.
- **Selected contract disappears.** If the selected contract is no longer among the store's contracts:
  - clear it, which makes the draft not ready;
  - run auto-select if applicable;
  - show "The selected contract is no longer available. Select another contract."
- **Existing lines are never changed** by changing the contract. Each line keeps its own price type. The new contract's individual prices apply only to lines added or edited afterwards.
- Inactive contracts are hidden from the picker. A selected contract that becomes inactive is treated as disappeared.

### 7.4 Delivery date picker

- "Today" is the device's local calendar date.
- The earliest selectable date is **tomorrow**. If the current value is earlier, the picker opens on the earliest selectable date.
- The latest selectable date is today + 365 days.
- The store's **days off** are not selectable. Days off are a list of specific calendar dates supplied by the backend, not weekdays.
- The final validation is the server's: "Delivery date must be in the future".

### 7.5 Warehouse and price type changes

- **Changing the warehouse** changes only the warehouse.
  - Lines remain, and their quantities are **not** clamped.
  - Displayed stock and the availability groups (§10) recompute against the new warehouse.
  - The catalog lists only products stocked at the new warehouse.
- **Changing the order price type** changes only the default for new lines. Existing lines keep their price type.

---

## 8. Price type resolution

Run this when a product is **added** to the draft through the catalog.

When an **existing line** is re-edited, the line's current price type is used, so a manual or earlier choice is preserved. If the line is unavailable (R-DATA-7), its type is re-resolved.

```
resolve(product, draft):
  base = draft.priceType
  rules = draft.selectedContract.individualPrices
  if rules is empty: candidate = base
  else:
    candidate =   the single rule with rule.product == product        → rule.priceType
               ?? the single rule with rule.group ∈ product.groups    → rule.priceType
               ?? base
  return candidate if product has a price for candidate, else NONE
```

- A rule is used only if **exactly one** matches at that level. Several matches count as no match, and resolution falls through to the next level.
- Group matching uses the product's **direct** group links only, not ancestor groups.
- **NONE** means the product cannot be added. Show the alert "Could not determine the price type for the selected products. Please add the needed products one at a time." and close the quantity input. If several products are being added at once and any one resolves to NONE, the whole batch is rejected.
- If `allowPriceTypeEdit` is on, the quantity input offers a price-type choice (§9.6). Resolution supplies only the initial value.

---

## 9. Product catalog: browse, search, filter, pick

Opened with "+" on a ready draft. The catalog works in the context of that draft: its warehouse, price types, discounts and contract apply as described below.

### 9.1 Capabilities

Layout, navigation and visual design are the target team's decision. The catalog MUST let the rep:

- browse the product list for the draft's warehouse (§9.3);
- search by name (§9.5) and apply filters (§9.4), seeing when filters are active;
- select several products and set their quantity in one step (§9.6);
- see the order totals while picking: total quantity, number of lines and total sum (discounted, §11). Totals cover **all lines of the order**, not just the visible ones.

An empty result shows "No items to display".

### 9.2 Product information

For each product the rep sees:

- name;
- unit price, **undiscounted**: under the line's price type if the product is in the order, otherwise under the resolved price type (§8); a clear "no price" indication if there is none;
- stock at the draft's warehouse, with a clear in-stock / out-of-stock indication;
- if the product is in the order: its quantity, its line sum (discounted, §11.2) and, if `discountEdit`, its line discount.

### 9.3 Base listing rules (always on)

1. A product is listed **only if it has a stock record for the draft's warehouse**. The record's amount may be 0.
2. The list is sorted by name, ascending, case-insensitive.
3. Search, filters and groups combine with **AND**.
4. Price type is **not** a listing filter. A product without a price shows "no price" and fails only when the rep tries to add it.

### 9.4 Filters

| Filter | Product passes if |
|---|---|
| Hide products with no stock | Stock at the draft's warehouse > 0. |
| Product groups | It is directly linked to any **selected** group, with OR across groups. |

Product groups form a tree:

- Siblings are sorted by sort index ascending; groups without an index come last, by name.
- Selecting a parent selects all its descendants. If a descendant is deselected afterwards, the parent counts as partially selected and no longer counts itself; only its still-selected descendants count.
- The rep can see which groups are fully or partially selected.

The rep can reset all filters at once. Filter choices last for one catalog session and reset when the catalog is closed. A product selection survives filtering and search, including selected products that become hidden.

### 9.5 Search

- A case-insensitive substring match on **product name**, debounced by about 500 ms.
- Always combined (AND) with the active filters, including when the query is cleared.
- The target app MAY also search code and external id.

### 9.6 Picking and quantity input

- **Out of stock.** Products with stock 0 at the warehouse cannot be added from the catalog. Attempting it shows "Product out of stock".
- **Single or batch.** The rep sets the quantity for one product or for several selected products at once. A "select all" action, if offered, selects only the in-stock products currently shown.
- **Quantity:**
  - required, whole number, ≥ 0;
  - **limit:** for each product being edited, max(stock at warehouse, the line's current quantity); the limit applied is the smallest of these. A rep can keep or lower an over-stock quantity (after a warehouse change), but cannot raise it above stock. Over the limit: "Value must be less than or equal to {max}";
  - no pack-size or multiplicity rule;
  - prefilled with the current quantity when exactly one product is edited.
- **Line discount**, only if `discountEdit`: validated as in §11.3; prefilled when exactly one product is edited.
- **Preview.** Before saving, the rep SHOULD see the resulting total for the products being edited (discounted, §11.2).
- **Price type:**
  - If `allowPriceTypeEdit`: the rep picks one price type for all products being edited, among the types every one of them has a price for. Initial value: their common type (the line's current type for existing lines, §8; the resolved type for new ones), else the order's type.
  - Otherwise the resolved price type and its price are shown, read-only.

**On save:**

- **Quantity 0** removes the products from the order. For products not in the order, it is a no-op.
- **Quantity > 0** creates or replaces a line per product with that quantity and price type.
- **Discount:**
  - It is overwritten if `discountEdit` is on AND (a single product is being edited OR the rep changed the discount).
  - Otherwise existing line discounts are kept, so a batch edit that leaves the discount untouched keeps each line's discount.
- The draft is kept immediately, including when the last line is removed. The selection clears.

---

## 10. Draft screen

> Screen layout, navigation, controls and visual design are the target team's decision. This section lists only what the rep must be able to see and do, and the rules that apply.

The rep MUST be able to:

- **See the context:** store name, public name and address; draft status (pending: "Waiting to be sent"; rejected: the rejection message).
- **Act on the draft:**
  - open order details (§7);
  - open the catalog, only when ready (§6.3);
  - send, only when sendable (§6.3) and not currently Sending;
  - get the PDF, only when ready;
  - delete the draft (§6.4).
- **See the lines grouped by availability** at the selected warehouse, where missing stock counts as 0:

  | Group | Condition |
  |---|---|
  | "Added products" | stock > 0 AND qty ≤ stock |
  | "Partially available" | stock > 0 AND qty > stock |
  | "Out of stock" | stock = 0 |

- **See for each line:**
  - name and code;
  - unit price;
  - line discount (if `discountEdit` and > 0);
  - ordered quantity against stock, with an indication of whether stock covers it;
  - line sum (discounted) and line VAT.

  Unavailable lines are handled as in R-DATA-7.
- **Change lines:**
  - edit a line through the quantity input (§9.6), also when it is out of stock; quantity 0 removes it;
  - delete a line. This SHOULD be confirmable or undoable.
- **See order totals:** Σ quantity, number of lines, Σ line sums, Σ line VAT.

An empty draft says so ("No products in the draft.") and points to adding products.

---

## 11. Calculations

All money maths uses **decimal arithmetic**, never binary floating point, with rounding **half away from zero** to 0.01. Intermediate divisions (VAT) are computed with at least 10 fractional digits before rounding.

### 11.1 Unit price

`unitPrice = catalog price of line.product under line.priceType`

This is live and VAT-inclusive.

### 11.2 Discounted line sum

The order and line discounts **compound multiplicatively**. The result is rounded **per unit** to kopecks, then multiplied by quantity:

```
od = orderDiscount% or 0
ld = lineDiscount% or 0
discountedUnit = round_to_0.01( unitPrice × (100 − od)/100 × (100 − ld)/100 )
lineSum        = discountedUnit × quantity
```

Example: unitPrice = 100.00, od = 10, ld = 5 → discountedUnit = 85.50; with qty 3, lineSum = 256.50.

### 11.3 Discount values

- Range 0–99 inclusive, in steps of 0.5. The decimal separator may be "," or ".".
- Pattern: 1–2 integer digits, an optional fraction.
- Empty or 0 means **no discount**. The value is stored as absent and not sent.
- Validation message: "Enter a discount from 0 to 99 in steps of 0.5%".
- Display: "10%" for whole values, "7.5%" otherwise.

### 11.4 VAT (extracted from a VAT-inclusive amount)

```
vat(amount) = amount / (1 + 0.22) × 0.22
```

- Line VAT = round_to_0.01(vat(lineSum)).
- Order VAT = Σ rounded line VAT. It is computed per line and then summed, not computed on the total, so the displayed line VATs add up to the displayed total.

### 11.5 Totals

| Total | Formula |
|---|---|
| Total quantity | Σ qty |
| Items | number of lines |
| Total sum | Σ lineSum |
| Total VAT | Σ vat(lineSum) |
| Total weight | Σ line weight. Used only in the PDF. Draft line weight = product weight × qty. On sent orders, the backend supplies the line weight. |

### 11.6 Server is authoritative

The submission carries **no prices or sums**. The backend prices the order. Client totals are informational.

---

## 12. Sending

### 12.1 Submission content

**Header:**

- warehouse;
- order price type;
- contract;
- delivery date (date only);
- delivery method (if enabled and set);
- promotion participation (yes/no, always sent; "no" when a promo action is used instead);
- promo action (if selected);
- order discount (only if > 0);
- comment (only if non-empty);

**Lines:** product, quantity, the line's price type, line discount (only if > 0). Quantity is always > 0.

Fields whose option (§4) is off are never sent.

**Idempotency key (MUST).** Each draft carries a client-generated UUID, the **submission id**.

- It is generated when the draft is created and sent with every attempt.
- The backend MUST treat a repeated submission id as the same order: return the existing order and do not create a duplicate.
- **Ambiguous outcome:** the backend may have accepted the order, but the app did not get a confirmation (for example, a timeout after the request was sent). The submission id is then kept, and any later edit shows a warning: "This order may already have been received. Changes made now may be ignored."
- After a **definite rejection** (a typed server error), the submission id is regenerated, so the corrected order is accepted as new.

The visit is **not** referenced.

### 12.2 Send flow (button pressed)

1. The draft enters **Sending** and a progress indicator is shown.
2. Outcomes:
   - **Accepted:**
     - delete the draft;
     - close the draft screen;
     - show "Order sent", with the server order number if available.
   - **Backend not reached, or outcome unknown:** the draft becomes **Pending** (§6.1). Show "The order is saved and will be sent automatically", then close the screen. Delivery is handled by the target app (§12.3).
   - **Rejected:** keep the draft on screen with its content unchanged, move it to the Rejected state (§6.1), and show the error. Known rejections:

     | Server condition | Message |
     |---|---|
     | Delivery date not in the future | "Delivery date must be in the future" |
     | Generic validation failure | "The order was rejected by the server. Check the order details and try again." |
     | Any other definite failure | "Failed to send the order. Please try again." |

     Field- or line-level server errors SHOULD be shown next to the offending field or line.

### 12.3 Delivery guarantees (business outcomes)

How and when pending orders are delivered (automatically, on a schedule, on a user action, together with other data) is the target team's decision. It MUST achieve these outcomes:

- **P1. Nothing is lost.** Every Send ends in exactly one of: Sent, Rejected (visible to the rep), or Pending. Pending drafts persist until delivered or deleted by the rep.
- **P2. Nothing is duplicated.** Every delivery attempt carries the draft's submission id (§12.1), so repeated attempts never create a second order.
- **P3. Latest content, re-validated.** A pending draft is delivered with its latest header and lines, re-validated just before delivery. If it is no longer sendable (§6.3), it is not delivered, stays Pending and shows "This draft can't be sent anymore — open it to check its details".
- **P4. Rejection is visible.** A server rejection during delivery moves the draft to Rejected, with the same messages as §12.2.
- **P5. Visibility.** The rep can always see which drafts are pending (marker in the Drafts list and on the draft screen) and which were rejected.
- **P6. Editing pending drafts.** A pending draft can be opened, edited, viewed as PDF and deleted. While a delivery attempt is in progress it is Sending, and edits are blocked.
- **P7. Resilience.** Local data maintenance (app updates, catalog changes) MUST NOT drop drafts, pending or not.
- **P8. Independence.** Orders do not reference visits. The relative order of delivering orders and other data is the target team's decision.
- **P9.** Pressing "Send" on a pending draft starts a new attempt immediately (§12.2).

---

## 13. Orders list

> Screen layout, navigation, controls and visual design are the target team's decision. This section lists only what the rep must be able to see and do, and the rules that apply.

The rep sees their drafts and their submitted orders.

### 13.1 Drafts

- **Per draft:** store name, public name, address, status (pending, or rejected with the reason).
- **Order:** last modified, newest first. Empty: "No drafts created".
- **Actions:**
  - open a draft;
  - delete a draft, with confirmation (§6.4);
  - delete all drafts (§6.4).

### 13.2 Submitted orders

- **Per order:** store name, address, order date (the order's business date, not its created-at timestamp). Status and amount MAY be added.
- **Order:** order date, newest first. Loaded page by page. Empty: "No orders created".
- **Open an order:** shows its details (§13.3).
- **Source:** the backend. Availability without connectivity is the target team's decision. A newly accepted order SHOULD appear the next time the list is shown. Load failure: "Failed to load sent orders. Check your network connection."
- **No changes:** submitted orders cannot be edited, repeated, copied or cancelled from the app.

### 13.3 Submitted order details

Opening a submitted order shows its details, read-only, from the backend's order details (B5):

- **Header:** the same fields as the PDF header (§14): order ID, creation date and time, store, contract, counterparty, responsible, delivery date and method, warehouse, price type, promotion, order discount.
- **Lines:** **final** items if present and non-empty, otherwise **pre-order** items. Per line: product, quantity, unit price (already discounted), line discount (if `discountEdit`), sum, VAT, weight.
- **Totals:** Σ quantity, Σ sum, Σ VAT, Σ weight.
- The price and sum semantics are those of the submitted order PDF (§14): discounts are not applied again.
- **Action "PDF":** opens the order PDF (§14).
- Availability without connectivity is the target team's decision. Load failure: "Failed to load order details. Check your network connection."

---

## 14. Order document (PDF)

The rep can produce a PDF of a ready draft (from the draft) or of a submitted order (from its details, §13.3), view it and share it. Sharing also covers printing and saving.

Document layout and styling are the target team's decision. The content rules below are required.

| | Draft PDF | Submitted order PDF |
|---|---|---|
| Precondition | draft ready | none |
| Data | the draft, its lines, catalog names, contract and counterparty, the signed-in rep as "Responsible" | the backend's order details. Availability without connectivity is the target team's decision. Load failure: "Failed to load order details. Check your network connection." |
| Lines | current draft lines | **final** items if present and non-empty, otherwise **pre-order** items |

If generation fails, the rep sees "Failed to generate the document".

**Header fields:**

| Field | Shown |
|---|---|
| Order ID, creation date and time | submitted orders only |
| Store code, store name, address | always |
| Contract, counterparty | always |
| Responsible (rep name) | always |
| Delivery date | always |
| Delivery method | `deliveryTypeEnabled` and set |
| Warehouse, price type | always |
| Promotion: promo action name if any, else yes/no | always |
| Order discount | `discountEdit` and > 0 |

**Lines:**

- **Columns:** line number, product, quantity (pcs), unit price, line discount (only with `discountEdit`), VAT (22%), sum, weight (kg).
- **Totals:** Σ quantity, Σ VAT, Σ sum, Σ weight.
- **Money:** 2 decimals.

**Price and sum semantics:**

- **Draft:** the price is the undiscounted unit price ("list price"), and the sum is the discounted line sum (§11.2).
- **Submitted order:** the backend's line price is **already discounted** ("price after discount"), so sum = price × qty. Discounts are shown for information only and MUST NOT be applied again.
- The price column's label MUST make clear which of the two it is.

All labels and values (including yes/no) MUST be localized.

---

## 15. Related features (integration points)

| Feature | Relation |
|---|---|
| **Visits** | "Create order" is offered in the visit's actions. Orders use the store's contracts and the backend-supplied "last used contract / warehouse" (B2). An order can be created from any visit the rep can conduct. If a visit's questionnaire contains a **product-reference question**, the visit MUST NOT start until the catalog is available (R-DATA-1). Message: "The products for the questionnaire are not available. Try again later." Making the catalog available MUST NOT delete drafts. |
| **Questionnaires** | Product pickers in questionnaires reuse this catalog (products, group tree) and the group filter. Optional, only if the target app has questionnaires. |
| **Visit card** | Shows an "order placed: yes/no" flag supplied by the backend. |
| **Dashboard** | "Orders" entry. |

---

## 16. Known issues in the reference implementation (do not copy)

> **Informational appendix.** The body of this spec is normative and already describes the intended behavior. This table only lists where the reference app differs, so that nobody "fixes" the spec back to match it.

| # | Reference behavior | Spec section |
|---|---|---|
| K1 | An app data upgrade and "Delete all drafts" wipe **all drafts, including unsent ones waiting for delivery, and the whole catalog**. | §6.4, P7 |
| K2 | No idempotency key, so a timeout after acceptance or a failed local delete produces duplicate orders. | §12.1 |
| K3 | A rejected draft waiting for delivery is never taken out of the queue, so it fails on every attempt. | §6.1 Rejected, P4 |
| K5 | A successful send shows "Order draft deleted". | §12.2 |
| K6 | Today is selectable as a delivery date, but the server rejects it. A past date keeps the draft "ready". | §6.3, §7.4 |
| K7 | Server validation details are discarded. | §12.2 |
| K8 | An empty comment is sent as "". | §7 row 11, §12.1 |
| K9 | Inactive contracts are pickable. A contract that vanished from the store stays selected. | §7.3 |
| K10 | Server-deleted products, stock records and warehouses persist locally. | R-DATA-5 |
| K11 | Swipe-delete has no confirmation. | §6.4 |
| K12 | Removing the last line in the catalog is not persisted. | §9.6 |
| K13 | The catalog totals sum only visible products. | §9.1 |
| K14 | "Select all" stops at the first out-of-stock product. | §9.6 |
| K15 | Quantity 0 on the draft screen keeps a 0-qty line, which is then sent. Quantity has no explicit ≥ 0 check. | §9.6, §10, §12.1 |
| K16 | The sent list downloads every page, with full details, on every open. | §13.2 |
| K17 | The PDF omits the store name. | §14 |
| K18 | The PDF "Price" column has different meanings on drafts and on sent orders. | §14 |
| K19 | PDF labels and the promotion Yes/No are hard-coded Russian. | §14 |
| K20 | Clearing the search drops non-group filters. | §9.5 |
| K21 | One malformed price invalidates the whole catalog. | R-DATA-6 |
| K22 | Draft deletion leaves draft-scoped store data (individual prices) behind. | §6.1 |
| K23 | A draft PDF error leaves the spinner forever. | §14 |
| K24 | A line whose price disappeared crashes the screen. | R-DATA-7 |
| K25 | Lines above stock cannot be edited, because the prefilled quantity fails validation. | §9.6 |
| K26 | Re-editing a line resets a manually chosen price type to the resolved one. | §8, §9.6 |
| K27 | VAT is computed in binary floating point, and line VATs are not rounded before summing. | §11.4 |
| K28 | Deferred delivery re-reads lines but uses a stale copy of the header. | P3 |
| K29 | Selecting a contract can set a price type that is unknown in the catalog (when price type editing is allowed). | §7.3 |

---

## 17. Out of scope / placeholders

Present in the reference app but excluded from this spec, either because they are non-functional placeholders or because they were deliberately scoped out. **Do not implement**:

- "Visit plan 0.00 / 0.00" in the catalog totals bar (placeholder).
- "Bonus discount 0.000%" on catalog rows when `discountEdit` is off (hard-coded).
- A table view mode for the catalog and the draft (dead code).
- Store-specific filters (server-defined product sets with colour coding), MML purchase-period filter, MML/new/payoff product flags, per-store product purchase history.
- Excel order-file import, including "original order" linking and the "preliminary order" PDF section.
- The read-only "stock at warehouse" browser screen.
- The store card's "Order history" section.
- A "Demo orders" mock module.

---

## 18. Backend capabilities required

These are abstract operations. Design the endpoints, transport and any caching or sync freely.

| # | Operation | Input | Output |
|---|---|---|---|
| B1 | Get catalog | none (current user) | products (prices, stock per warehouse, group links), groups, price types, warehouses |
| B2 | Get store order data | store | contracts (+counterparty, default price type, default warehouse, active, individual prices), promo actions (id, name, start, end), days off (list of calendar dates), last used contract and warehouse |
| B3 | Submit order | §12.1 + submission id | order id and number. A repeated submission id returns the existing order (idempotent). Typed rejections: date not in future, validation errors per field and line |
| B4 | List rep's orders | page cursor | id, store (id, name, code, address), order date, created-at, delivery date (and optionally status, total) |
| B5 | Get order details | order id | header (contract, counterparty, price type, warehouse, rep, delivery date and method, promotion flag, discount), pre-order items and final items (id, name, qty, price already discounted, weight, discount) |
| B6 | Tenant config | — | options of §4 |
| B7 | User permissions | — | "orders enabled", "can create orders" |

---

## 19. User-facing messages

These are English reference texts. Keep the meaning and localize.

| Context | Text |
|---|---|
| Catalog unavailable | Order data is not available right now |
| Store data unavailable | Store data is not available right now |
| Prices changed | Attention: Product prices have been updated. Please check the data in your order drafts. |
| Details incomplete | Order details are not filled in |
| Empty draft | No products in the draft. |
| Delete draft confirm | Are you sure you want to delete the order draft? |
| Delete all confirm | Are you sure you want to delete all order drafts? |
| Draft deleted | Order draft deleted |
| Order sent | Order sent (№ {number}) |
| Generic send failure | Failed to send the order. Please try again. |
| Possibly received | This order may already have been received. Changes made now may be ignored. |
| Local save failure | Failed to save changes |
| No contracts | This store has no contracts. An order can't be created. |
| Contract gone | The selected contract is no longer available. Select another contract. |
| Unavailable line | Unavailable |
| PDF generation failure | Failed to generate the document |
| Bulk delete with pending | {n} of them are waiting to be sent and will be lost. |
| Became pending | The order is saved and will be sent automatically |
| Pending marker | Waiting to be sent |
| Not sendable anymore | This draft can't be sent anymore — open it to check its details |
| Date rejection | Delivery date must be in the future |
| Generic rejection | The order was rejected by the server. Check the order details and try again. |
| Price type unresolved | Could not determine the price type for the selected products. Please add the needed products one at a time. |
| Out of stock | Product out of stock |
| Discount validation | Enter a discount from 0 to 99 in steps of 0.5% |
| Empty lists | No drafts created / No orders created / No items to display |
| Sent list failure | Failed to load sent orders. Check your network connection. |
| PDF failure | Failed to load order details. Check your network connection. |
| Questionnaire blocked | The products for the questionnaire are not available. Try again later. |
| Availability groups | Added products / Partially available / Out of stock |
| Filters | Hide products with no stock |

---

## 20. Acceptance criteria

Each criterion is written as Given / When / Then.

**Draft and details**

1. Given a store with no draft, when the rep taps "Create order", then a draft is created with the store's last contract and warehouse prefilled (if still valid). Reopening returns the same draft.
2. Given `allowPriceTypeEdit` = off, when the rep selects contract C, then the price type becomes C's default and is read-only.
3. Given existing lines, when the rep changes the contract or the price type, then the existing lines keep their price types and quantities.
4. Given the store has day off D, when the rep opens the delivery date picker, then D, today and past dates are not selectable. Given a draft whose stored delivery date has passed, then Send is disabled and Details highlights the date.
5. Given a draft missing any required detail, when the rep tries to open the catalog or the PDF, then "Order details are not filled in" is shown. Send stays disabled.

**Pricing**

6. Given a contract with an individual price "group G → price type P" and product X in G with a price under P, when X is added, then the line uses P.
7. Given a contract with an individual price "product X → P" and "group G → Q" where X ∈ G, when X is added, then the line uses P (product beats group).
8. Given product X with no price under the resolved type, when the rep adds X, then the "Could not determine the price type…" alert is shown and nothing is added.
9. Given price 100.00, order discount 10%, line discount 5% and quantity 3, then the line total is 256.50 and the line VAT is 46.25 (256.50 / 1.22 × 0.22 = 46.254…).
10. Given discount input "7,5", then it is accepted as 7.5%. "7.3" and "100" are rejected with the discount validation message.

**Catalog**

11. Given warehouse W, then only products with a stock record at W are listed, sorted by name.
12. Given a product with stock 0 at W, when the rep taps it, then "Product out of stock" is shown.
13. Given products A (stock 5) and B (stock 3) selected, when the rep enters quantity 4, then validation fails (max 3).
14. Given a checked parent group, then products linked directly to it or to any of its descendants are listed.

**Sending and delivery**

15. Given the backend cannot be reached, when the rep taps "Send", then the draft becomes Pending, "The order is saved and will be sent automatically" is shown, the Drafts list marks it as pending, and it survives an app restart.
16. Given a Pending draft, when it is later delivered and accepted, then the draft is deleted and the order appears in the Sent list.
17. Given a server rejection "date not in future", then the draft stays unchanged with "Delivery date must be in the future".
18. Given 2 pending drafts where one became not sendable before delivery, then the other is delivered and deleted, and the first is not delivered, stays Pending and shows "This draft can't be sent anymore…".
19. Given a timeout after the server accepted the order, when the order is retried, then no duplicate order is created (idempotency key).
20. Given a catalog change while drafts are pending, then the pending drafts still exist.
21. Given a successful send, then the draft disappears from the Drafts list and the order appears in the Sent list.

**PDF**

22. Given a sent order with final items, then the PDF table shows the final items. With final items empty, it shows the pre-order items.
23. Given a sent order with server price 85.50 and a line discount of 5%, then the PDF line sum = 85.50 × qty. The discount is not re-applied.
24. Given the sent order's details cannot be loaded, when the rep opens the order, then "Failed to load order details. Check your network connection." is shown instead of an endless loading state.

**Added robustness**

25. Given a draft line whose product lost its price after a catalog update, then the line shows "Unavailable", is excluded from totals, and Send is disabled until the line is fixed or removed. The app does not crash.
26. Given a pending draft rejected by the server during delivery, then it becomes Rejected, is no longer pending, and the Drafts list shows a warning marker with the reason.
27. Given a line with qty 10 and warehouse stock 4 (after a warehouse change), when the rep opens it, then the prefilled 10 is valid, 8 is accepted, and 11 is rejected.
28. Given the selected contract is removed from the store on the backend, when Details loads store data, then the contract is cleared, the draft is not ready, and "The selected contract is no longer available…" is shown.
29. Given a line with a manually chosen price type P (allowPriceTypeEdit on), when the rep re-opens the line, then P is preselected.
30. Given "Delete all drafts" is confirmed, then all drafts are gone and the catalog is unaffected.
31. Given a submitted order, when the rep opens it from the Sent list, then its details (header, lines, totals) are shown, and the "PDF" action opens the order PDF.

---
---

<a id="ru"></a>

# Спецификация фичи: Полевые заказы (предзаказы)

> Перевод английской версии выше. При расхождениях приоритет у английской версии.

> **Аудитория:** инженер или ИИ-агент, реализующий эту фичу в *другом* приложении — со своим бэкендом, архитектурой, моделью данных и офлайн-системой.
> **Характер документа:** бизнес-уровень, без привязки к реализации. Названия сущностей, полей и экранов описательные, а не обязательные. Сопоставьте их со своей моделью.
> **Источник:** восстановлено по эталонной реализации (мобильное приложение Field First). Там, где эталон ведёт себя странно, спецификация описывает *задуманное* поведение; расхождения перечислены для справки в §16 «Известные проблемы эталонной реализации».
>
> **Делегировано целевой команде:** работа со связью, синхронизация данных, кэширование, офлайн-хранение и отложенная доставка заказов. Эта спецификация задаёт только **бизнес-результаты**, которых должны достигать эти механизмы (§5.3, §5.4, §12.3). Как именно их достигать, она не предписывает.
>
> Ключевые слова **MUST**, **SHOULD**, **MAY** соответствуют RFC 2119. В русской версии они переданы как **ДОЛЖНО** (MUST), **НЕ ДОЛЖНО** (MUST NOT), **СЛЕДУЕТ** (SHOULD), **МОЖЕТ** (MAY). Тексты интерфейса взяты из `assets/translations/ru.json`; тексты, для которых ключа пока нет, помечены «(новое)».

---

## Содержание

1. Назначение и границы
2. Глоссарий
3. Участники, доступность и точки входа
4. Параметры конфигурации
5. Справочные данные
6. Жизненный цикл черновика заказа
7. Реквизиты заказа
8. Определение типа цены
9. Каталог товаров: просмотр, поиск, фильтры, подбор
10. Экран черновика
11. Расчёты
12. Отправка
13. Список заказов
14. Документ заказа (PDF)
15. Связанные фичи (точки интеграции)
16. Известные проблемы эталонной реализации (не копировать)
17. Вне рамок / заглушки
18. Необходимые возможности бэкенда
19. Сообщения для пользователя
20. Критерии приёмки

---

## 1. Назначение и границы

Торговые представители (ТП) посещают торговые точки (ТТ). Во время визита или вне его ТП составляет для ТТ **предзаказ** и отправляет его в бэк-офис.

ТП:

- выбирает договор, склад, тип цены и дату доставки;
- подбирает товары из каталога, видя цену и остаток на складе.

Бэк-офис оценивает, подтверждает и исполняет заказ. После этого ТП может просматривать ранее отправленные заказы и формировать PDF-документ любого заказа или черновика.

ТП работают в полях, где связь ненадёжна. Как целевое приложение с этим справляется — его собственное решение. Бизнес-требования изложены в §5.3 (данные, доступные для составления заказов) и §12.3 (ни один отправленный заказ не теряется и не дублируется).

**Входит в рамки:**

- Справочные данные: каталог товаров, цены, остатки, договоры.
- Черновики заказов: по одному на ТТ.
- Реквизиты заказа.
- Подбор товаров с фильтрами.
- Скидки.
- Отправка.
- Список заказов.
- PDF заказа.

**Вне рамок:** обработка в бэк-офисе, статусы заказа помимо «отправлен», редактирование или отмена отправленных заказов.

---

## 2. Глоссарий

| Термин | Значение |
|---|---|
| **Торговая точка (ТТ)** | Розничная точка продаж, которую обслуживает ТП. Имеет название, публичное название, код, адрес, координаты и выходные дни. Уже существует в целевом приложении. |
| **Торговый представитель (ТП, сотрудник)** | Вошедший в систему пользователь, создающий заказы. |
| **Товар** | Продаваемая позиция (SKU). Имеет название, код (артикул), внешний идентификатор, вес, принадлежность к группам, цены и остатки по складам. |
| **Группа товаров** | Узел дерева категорий неограниченной глубины. Товар может входить в несколько групп. |
| **Тип цены** | Именованный прайс-лист, например «Оптовая» или «Розничная». У товара не более одной цены на каждый тип цены. |
| **Цена** | Цена за единицу товара по типу цены, в рублях, **с НДС**. |
| **Склад** | Склад, с которого отгружается товар. |
| **Остаток** | Доступное целое количество товара на складе. Не более одной записи на пару товар × склад. |
| **Контрагент (партнёр)** | Юридическое лицо, с которым заключён договор ТТ. |
| **Договор** | Соглашение между поставщиком и контрагентом по ТТ. Имеет название, признак активности, тип цены по умолчанию, необязательный склад по умолчанию, контрагента и список индивидуальных цен. У ТТ 0..N договоров. |
| **Индивидуальная цена** | Правило договора: «для товара X (или любого товара группы G) использовать тип цены P». Переопределяет **тип** цены, а не сумму. |
| **Черновик заказа** | Редактируемый, не отправленный заказ. **Не более одного на ТТ.** |
| **Строка заказа** | Один товар в черновике: товар, количество, собственный тип цены строки и необязательная скидка на строку. Не более одной строки на товар. |
| **Реквизиты заказа** | Поля заголовка черновика: договор, склад, тип цены, дата доставки, способ доставки, скидка, акция, комментарий. |
| **Черновик, ожидающий отправки** | Черновик, который ТП отправил, но принятие которого бэкенд ещё не подтвердил — например, потому что до бэкенда не удалось достучаться. Ожидает доставки. |
| **Отправленный заказ** | Заказ, принятый бэкендом. Черновика больше не существует. |
| **Позиции предзаказа / итоговые позиции** | У отправленного заказа есть строки, отправленные ТП (**предзаказ**). Позже у него могут появиться строки, подтверждённые бэк-офисом (**итоговые**). |
| **Промо-акция** | Именованная акция с датами действия, доступная для ТТ. |
| **Способ доставки** | Отгрузка (доставляет поставщик) или Самовывоз (забирает покупатель). |
| **Недоступная строка** | Строка черновика, чей товар или цена по типу цены строки больше не существует в текущем каталоге (после обновления каталога). См. R-DATA-7. |

> **Ненормативные значения.** Размеры в пикселях, проценты оттенков, максимальная ширина контента, названия полей и написание ключей параметров — подсказки из эталонного интерфейса. Сопоставляйте их свободно.

---

## 3. Участники, доступность и точки входа

### 3.1 Доступность

| Возможность | Условие |
|---|---|
| Видеть пункт **«Заказы»** (список заказов) на главном экране/дашборде | Включена пользовательская настройка «заказы включены». |
| Видеть **«Создать заказ»** для ТТ | У ТТ **≥ 1 договора** И у пользователя есть роль/право «может создавать заказы». |

### 3.2 Точки входа

| Откуда | Действие | Результат |
|---|---|---|
| Главный экран/дашборд | «Заказы» | Список заказов (§13). |
| Список ТТ / карта ТТ, лист действий ТТ | «Создать заказ» | Открывает черновик этой ТТ (создаёт при необходимости). |
| Внутри активного визита, лист действий визита | «Создать заказ» | То же, что выше. |
| Список заказов → раздел «Черновики» | Нажатие на строку | Открывает черновик этой ТТ. |
| Список заказов → раздел «Отправленные» | Открыть заказ | Детали заказа (§13.3). |

Черновик идентифицируется только по ТТ. Он **не** привязан к визиту, и несколько визитов в одну ТТ используют один черновик.

---

## 4. Параметры конфигурации

Параметры задаются на тенант/проект. Целевое приложение ДОЛЖНО поддерживать каждый как переключатель с указанным значением по умолчанию.

| Параметр | По умолчанию | Когда ВКЛ | Когда ВЫКЛ |
|---|---|---|---|
| `allowPriceTypeEdit` | выкл | ТП может выбрать тип цены заказа и тип цены для каждой строки. | Тип цены берётся из выбранного договора и только для чтения. Договор выбирается автоматически (§7.3). |
| `allowStockEdit` | **вкл** | ТП может выбрать склад. | Склад берётся из склада договора по умолчанию и только для чтения. Договор выбирается автоматически. |
| `discountEdit` | выкл | Скидки на заказ и на строку редактируемы и отображаются, в том числе в PDF. | Нет полей и подписей скидок. Скидки не применяются и не отправляются. |
| `deliveryTypeEnabled` | выкл | Способ доставки отображается и **обязателен**. По умолчанию — Отгрузка. Отправляется с заказом и отображается в PDF. | Способ доставки скрыт, никогда не обязателен и не отправляется. |
| `promoActionsEnabled` | выкл | ТП выбирает одну из промо-акций ТТ. | ТП отмечает флажок да/нет «Участие в акции». |

**Изменение параметров при существующих черновиках.** Параметры вычисляются в момент использования. Сохранённое значение, чей параметр теперь выключен, игнорируется: не отображается, не учитывается в расчётах, не отправляется и не требуется. Это касается скидки, способа доставки и промо-акции.

Константы:

- **Ставка НДС 22%**, цены включают НДС.
- **Валюта RUB**, 2 знака после запятой (копейки).

Целевому приложению СЛЕДУЕТ сделать эти константы настраиваемыми.

---

## 5. Справочные данные

### 5.1 Два вида

| Вид | Содержимое | Область | Обновление |
|---|---|---|---|
| **A. Каталог** | Товары (с ценами по типам цен, остатками по складам, связями с группами), дерево групп товаров, типы цен, склады | На пользователя/тенант. Одинаков для всех ТТ. | Актуальность поддерживает целевое приложение (§5.3) |
| **B. Данные заказа ТТ** | Договоры (с индивидуальными ценами), промо-акции, выходные дни ТТ | На ТТ | Используются на экране «Реквизиты» (§5.4, §7.2) |

### 5.2 Атрибуты каталога (бизнес-смысл)

- **Товар:** id, название, код (артикул, может отсутствовать), внешний id (id в учётной системе, может отсутствовать), вес в кг (0, если отсутствует), список цен, список остатков, список id групп.
- **Цена:** id типа цены и цена за единицу (с НДС).
- **Остаток:** id склада и целое количество.
- **Группа:** id, название, id родительской группы (null для корня), индекс сортировки (может быть null).
- **Тип цены:** id, внешний id, название.
- **Склад:** id, название.

Не моделируются и поэтому отсутствуют в фиче: размер упаковки / кратность, минимальное количество заказа, единица измерения (всегда «шт.»), НДС на уровне товара, признак активности товара.

### 5.3 Требования к доступности каталога

Как каталог получается, хранится, обновляется и остаётся доступным без связи — решение целевой команды. Решение ДОЛЖНО обеспечивать следующие результаты:

1. **R-DATA-1.** Всякий раз, когда ТП открывает черновик, каталог доступен для составления заказа, в том числе в типичных полевых условиях с плохой связью или без неё.
2. **R-DATA-2.** Если каталог недоступен вовсе, экран черновика вместо содержимого черновика показывает поясняющее состояние («Данные заказов сейчас недоступны» (новое)). Целевое приложение МОЖЕТ предложить способ получить данные.
3. **R-DATA-3.** Строки заказа **не хранят цену**. Цена строки всегда читается из текущего каталога. Когда каталог меняется, а в открытом черновике уже есть строки, приложение ДОЛЖНО показать оповещение: заголовок «Внимание», текст «Цены на товары обновлены. Пожалуйста, проверьте данные в черновиках заказов.»
4. **R-DATA-4.** Изменения каталога НЕ ДОЛЖНЫ удалять черновики, в том числе ожидающие отправки.
5. **R-DATA-5.** Элементы, удалённые на сервере (товары, записи остатков, склады), исчезают из каталога, который видит ТП.
6. **R-DATA-6.** Некорректный элемент, например цену, ссылающуюся на неизвестный тип цены, СЛЕДУЕТ пропустить и залогировать. Он НЕ ДОЛЖЕН делать недействительным весь каталог.
7. **R-DATA-7.** После изменения каталога строка может стать **недоступной**: её товар исчез, или у товара нет цены по типу цены строки.
    - Строка показывает цену и сумму как недоступные, с меткой «Недоступно» (новое).
    - Её сумма исключается из итогов.
    - «Отправить» недоступна, пока есть хотя бы одна недоступная строка. ТП должен заново выбрать тип цены для строки или удалить её.
    - Черновик, ожидающий отправки, с недоступными строками не доставляется (§12.3, P3).
    - PDF черновика выводит строку без цены и суммы.

    Строка, чья запись остатка исчезла, **не** считается недоступной. Она считается с остатком 0, что помещает её в группу «Нет на остатке» (§10).

### 5.4 Требования к данным заказа ТТ

Как данные заказа ТТ получаются, хранятся и остаются доступными — решение целевой команды. Решение ДОЛЖНО обеспечивать следующие результаты:

- **R-STORE-1.** Экран «Реквизиты» работает с данными заказа ТТ (договоры, индивидуальные цены, промо-акции, выходные дни). Если эти данные недоступны, экран показывает «Данные торговой точки сейчас недоступны» (новое), и ТП не может выбрать договор, дату доставки или промо-акцию.
- **R-STORE-2.** Данные, которые ТП видит по ТТ, полны и согласованы: договоры, индивидуальные цены или промо-акции, удалённые на сервере, исчезают, и ничего из более старой версии к ним не подмешивается.
- **R-STORE-3.** Индивидуальные цены нужны для определения типа цены (§8).

---

## 6. Жизненный цикл черновика заказа

### 6.1 Состояния

Переходы:

| Из | Событие | В |
|---|---|---|
| (нет) | ТП открывает «Создать заказ» для ТТ или нажимает на её черновик | Черновик |
| Черновик | ТП нажимает «Отправить» | Отправляется |
| Отправляется | Бэкенд принял заказ | Отправлен |
| Отправляется | Бэкенд окончательно отклонил заказ | Черновик (Отклонён) |
| Отправляется | Бэкенд недоступен или исход неизвестен | Ожидает отправки |
| Ожидает отправки | Доставлен позже и принят | Отправлен |
| Ожидает отправки | Доставлен позже и отклонён | Черновик (Отклонён) |
| Ожидает отправки | ТП нажимает «Отправить» | Отправляется |
| Черновик (Отклонён) | ТП исправляет и нажимает «Отправить» | Отправляется |
| Черновик, Ожидает отправки, Черновик (Отклонён) | ТП удаляет черновик или «Удалить все черновики» | Удалён |

| Состояние | Значение |
|---|---|
| **Черновик** | Не отправлен и редактируем. Каждое изменение сохраняется сразу: кнопки «сохранить» нет, черновики переживают перезапуск приложения. |
| **Отправляется** | Идёт отправка. Черновик нельзя редактировать или отправить повторно, пока исход не известен. |
| **Ожидает отправки** | ТП нажал «Отправить», но бэкенд не подтвердил принятие. Заказ НЕ ДОЛЖЕН потеряться: он переживает перезапуск приложения и доставляется позже. Когда и как — решение целевой команды (§12.3). Черновик остаётся редактируемым, и доставляется его актуальное содержимое. Показывает метку «ожидает отправки». |
| **Отправлен** | Бэкенд принял его. Черновик и **все данные, относящиеся к черновику**, удаляются. |
| **Удалён** | Удалён ТП. Очистка та же, что при «Отправлен». |
| **Отклонён** (подсостояние Черновика) | Бэкенд окончательно отклонил последнюю отправку. Черновик хранит ошибку, которая показывается в черновике и в списке «Черновики» до следующей отправки. |

### 6.2 Создание

При первом открытии для ТТ создаётся черновик с:

- снимком ТТ (id, название, публичное название, адрес, код, координаты);
- **последним использованным договором** и **последним использованным складом** ТТ как подсказками из записи ТТ (используются для предзаполнения, §7.1);
- договорами ТТ;
- всеми реквизитами пустыми, акция = нет.

### 6.3 Готовность («реквизиты заполнены»)

Черновик **готов**, когда заданы все поля:

- договор,
- склад,
- тип цены,
- дата доставки,
- способ доставки, **только если** `deliveryTypeEnabled`.

Сохранённая дата доставки, которая теперь раньше самой ранней доступной для выбора даты (§7.4), всё равно считается заданной. Экран «Реквизиты» подсвечивает её сообщением «Дата доставки должна быть в будущем». Для **возможности отправки** дополнительно требуется корректная дата.

Ограничения по готовности:

| Действие | Требует |
|---|---|
| Открыть каталог товаров («+») | готовность |
| PDF | готовность |
| Отправить | готовность И ≥ 1 строки И корректная дата доставки И нет недоступных строк |

Если ТП пытается открыть каталог или PDF неготового черновика, показать «Реквизиты заказа не заполнены».

### 6.4 Удаление

- **Один черновик:** удаление черновика — из самого черновика или из списка «Черновики» — запрашивает подтверждение: «Вы действительно желаете удалить черновик заказа?». При успехе показать «Черновик заказа удален».
- **Все черновики:** «Удалить все черновики» запрашивает «Вы действительно желаете удалить все черновики заказов?».
  - Если какие-либо черновики ожидают отправки, подтверждение ДОЛЖНО добавлять: «{n} из них ожидают отправки и будут потеряны.» (новое)
  - Удаляются только черновики. Каталог при этом НЕ ДОЛЖЕН затрагиваться.

**Черновики вне текущих прав.** Если ТТ теряет все договоры или пользователь теряет право «может создавать заказы», существующие черновики остаются в списке, их можно открывать, просматривать и удалять. Отправка всё равно выполняется, решение принимает бэкенд.

---

## 7. Реквизиты заказа

> Компоновка экранов, навигация, элементы управления и визуальный дизайн — решение целевой команды. В разделе перечислено только то, что ТП должен видеть и уметь делать, и действующие правила.

| Поле | Редактируется | Правила |
|---|---|---|
| ТТ | нет | Название ТТ. |
| Контрагент | нет | Берётся из выбранного договора. |
| Договор | да | Один из активных договоров ТТ (§7.3). |
| Склад | только при `allowStockEdit` | Любой склад; иначе берётся из договора. |
| Дата доставки | да | §7.4. |
| Способ доставки | только при `deliveryTypeEnabled` | Отгрузка или Самовывоз. |
| Адрес доставки | нет | Адрес ТТ. |
| Тип цены | только при `allowPriceTypeEdit` | Любой тип цены; иначе берётся из договора. |
| Скидка на заказ | только при `discountEdit` | §11.3. |
| Акция | да | `promoActionsEnabled` вкл: одна из действующих сегодня промо-акций ТТ или ни одной. Выкл: да/нет «участвует в акции». |
| Комментарий | да | Свободный текст, обрезается по краям; строка из одних пробелов считается пустой. Ограничение длины задаёт бэкенд. |

Каждое изменение сохраняется сразу. Если изменение сохранить не удалось, остаётся прежнее значение, и ТП видит «Не удалось сохранить изменения» (новое).

### 7.1 Предзаполнение при открытии реквизитов

Заполняются только поля, которые ещё пусты:

1. **Договор:** последний использованный договор ТТ, если он есть среди договоров ТТ.
2. **Тип цены:** тип цены по умолчанию этого договора, если он есть в каталоге.
3. **Склад:** последний использованный склад ТТ, если он есть в каталоге.
4. **Способ доставки:** Отгрузка, если `deliveryTypeEnabled` включён.

Для даты доставки, комментария, скидки и акции **значений по умолчанию нет**.

### 7.2 Использование данных заказа ТТ

Экран «Реквизиты», выбор договора, выбор даты доставки (выходные дни) и выбор промо-акции используют данные заказа ТТ (§5.4). Этим данным СЛЕДУЕТ быть настолько актуальными, насколько целевое приложение может обеспечить в момент, когда ТП редактирует реквизиты. Правила, зависящие от договора (§7.3), применяются заново всякий раз, когда эти данные меняются.

### 7.3 Правила, зависящие от договора

Каждое правило «установить из договора» ниже применяется, только если целевой тип цены или склад есть в каталоге. Иначе текущее значение сохраняется.

- **При выборе договора:**
  - заполнить тип цены значением договора по умолчанию, если тип цены пуст;
  - заполнить склад складом договора по умолчанию, если склад пуст и у договора есть склад по умолчанию.
- **Заблокированные поля.** Если `allowPriceTypeEdit` выключен, тип цены **всегда перезаписывается** из договора. Если `allowStockEdit` выключен, склад **всегда перезаписывается** из договора. Если тип цены или склад договора неизвестен в каталоге, сохраняется текущее значение.
- **Автовыбор.** Выполняется всякий раз, когда меняются данные заказа ТТ или открывается экран «Реквизиты», и только если хотя бы один из параметров выше выключен.
  - Если договор не выбран, автоматически выбрать **первый** активный договор ТТ и применить правила заблокированных полей.
  - Если договор выбран и всё ещё существует, применить правила, не меняя договор.
  - Если у ТТ нет договоров, показать «У этой торговой точки нет договоров. Создать заказ невозможно.» (новое) ТП не может продолжить.
- **Выбранный договор исчез.** Если выбранного договора больше нет среди договоров ТТ:
  - сбросить его, из-за чего черновик становится неготовым;
  - выполнить автовыбор, если применимо;
  - показать «Выбранный договор больше недоступен. Выберите другой договор.» (новое)
- **Существующие строки никогда не меняются** при смене договора. Каждая строка сохраняет свой тип цены. Индивидуальные цены нового договора применяются только к строкам, добавленным или отредактированным после этого.
- Неактивные договоры скрыты в выборе. Выбранный договор, ставший неактивным, считается исчезнувшим.

### 7.4 Выбор даты доставки

- «Сегодня» — локальная календарная дата устройства.
- Самая ранняя доступная дата — **завтра**. Если текущее значение раньше, выбор открывается на самой ранней доступной дате.
- Самая поздняя доступная дата — сегодня + 365 дней.
- **Выходные дни** ТТ выбрать нельзя. Выходные дни — это список конкретных календарных дат, поставляемый бэкендом, а не дни недели.
- Окончательную проверку выполняет сервер: «Дата доставки должна быть в будущем».

### 7.5 Смена склада и типа цены

- **Смена склада** меняет только склад.
  - Строки остаются, их количества **не** обрезаются.
  - Отображаемые остатки и группы по наличию (§10) пересчитываются по новому складу.
  - Каталог показывает только товары, имеющиеся на новом складе.
- **Смена типа цены заказа** меняет только значение по умолчанию для новых строк. Существующие строки сохраняют свой тип цены.

---

## 8. Определение типа цены

Выполняется, когда товар **добавляется** в черновик через каталог.

При повторном редактировании **существующей строки** используется текущий тип цены строки, поэтому ручной или ранее сделанный выбор сохраняется. Если строка недоступна (R-DATA-7), её тип определяется заново.

```
resolve(product, draft):
  base = draft.priceType
  rules = draft.selectedContract.individualPrices
  if rules is empty: candidate = base
  else:
    candidate =   the single rule with rule.product == product        → rule.priceType
               ?? the single rule with rule.group ∈ product.groups    → rule.priceType
               ?? base
  return candidate if product has a price for candidate, else NONE
```

- Правило используется, только если на данном уровне совпадает **ровно одно**. Несколько совпадений считаются отсутствием совпадения, и определение переходит на следующий уровень.
- Совпадение по группе использует только **прямые** связи товара с группами, без групп-предков.
- **NONE** означает, что товар нельзя добавить. Показать оповещение «Не удалось определить тип цены для выбранных товаров. Пожалуйста, добавьте нужные товары по-одному.» и закрыть ввод количества. Если добавляется сразу несколько товаров и хотя бы один даёт NONE, весь пакет отклоняется.
- Если `allowPriceTypeEdit` включён, ввод количества предлагает выбор типа цены (§9.6). Определение задаёт только начальное значение.

---

## 9. Каталог товаров: просмотр, поиск, фильтры, подбор

Открывается кнопкой «+» на готовом черновике. Каталог работает в контексте этого черновика: его склад, типы цен, скидки и договор применяются, как описано ниже.

### 9.1 Возможности

Компоновка, навигация и визуальный дизайн — решение целевой команды. Каталог ДОЛЖЕН позволять ТП:

- просматривать список товаров для склада черновика (§9.3);
- искать по названию (§9.5) и применять фильтры (§9.4), видя, что фильтры активны;
- выбрать несколько товаров и задать им количество за один шаг (§9.6);
- видеть итоги заказа во время подбора: общее количество, число строк и итоговую сумму (со скидкой, §11). Итоги охватывают **все строки заказа**, а не только видимые.

Пустой результат показывает «Нет элементов для отображения».

### 9.2 Информация о товаре

По каждому товару ТП видит:

- название;
- цену за единицу **без скидки**: по типу цены строки, если товар уже в заказе, иначе по определённому типу цены (§8); явный признак «нет цены», если цены нет;
- остаток на складе черновика с явным признаком «есть / нет на остатке»;
- если товар в заказе: его количество, сумму строки (со скидкой, §11.2) и, при `discountEdit`, скидку на товар.

### 9.3 Базовые правила списка (действуют всегда)

1. Товар выводится, **только если у него есть запись остатка для склада черновика**. Количество в записи может быть 0.
2. Список сортируется по названию, по возрастанию, без учёта регистра.
3. Поиск, фильтры и группы объединяются через **И**.
4. Тип цены **не** является фильтром списка. Товар без цены показывается как «нет цены» и вызывает ошибку только при попытке ТП его добавить.

### 9.4 Фильтры

| Фильтр | Товар проходит, если |
|---|---|
| Скрыть товары без остатка | Остаток на складе черновика > 0. |
| Группы товаров | Товар напрямую связан с любой **выбранной** группой; между группами — ИЛИ. |

Группы товаров образуют дерево:

- Соседние группы сортируются по индексу сортировки по возрастанию; группы без индекса идут последними, по названию.
- Выбор родителя выбирает всех его потомков. Если потом снять выбор с потомка, родитель считается выбранным частично и сам больше не учитывается; учитываются только его ещё выбранные потомки.
- ТП видит, какие группы выбраны полностью, а какие частично.

ТП может сбросить все фильтры разом. Выбор фильтров действует в течение одного сеанса каталога и сбрасывается при закрытии каталога. Выбор товаров сохраняется при фильтрации и поиске, в том числе для выбранных товаров, которые стали скрыты.

### 9.5 Поиск

- Поиск подстроки в **названии товара** без учёта регистра, с задержкой (debounce) около 500 мс.
- Всегда объединяется (И) с активными фильтрами, в том числе когда запрос очищен.
- Целевое приложение МОЖЕТ также искать по коду и внешнему id.

### 9.6 Подбор и ввод количества

- **Нет на остатке.** Товары с остатком 0 на складе нельзя добавить из каталога. При попытке показывается «Товар закончился».
- **Один или несколько.** ТП задаёт количество для одного товара или сразу для нескольких выбранных. Действие «выбрать все», если оно есть, выбирает только показанные сейчас товары с остатком.
- **Количество:**
  - обязательно, целое число, ≥ 0;
  - **предел:** для каждого редактируемого товара — max(остаток на складе, текущее количество строки); применяется наименьший из них. ТП может сохранить или уменьшить количество выше остатка (после смены склада), но не может поднять его выше остатка. При превышении: «Значение должно быть не больше {max}» (новое);
  - кратности упаковки нет;
  - при редактировании ровно одного товара предзаполняется текущим количеством.
- **Скидка на товар**, только при `discountEdit`: проверяется как в §11.3; предзаполняется при редактировании ровно одного товара.
- **Предпросмотр.** Перед сохранением ТП СЛЕДУЕТ видеть итоговую сумму по редактируемым товарам (со скидкой, §11.2).
- **Тип цены:**
  - При `allowPriceTypeEdit` ТП выбирает один тип цены для всех редактируемых товаров среди тех, по которым цена есть у каждого из них. Начальное значение: их общий тип (для существующих строк — текущий тип строки, §8; для новых — определённый тип), иначе тип цены заказа.
  - Иначе показываются определённый тип цены и цена, только для чтения.

**При сохранении:**

- **Количество 0** удаляет товары из заказа. Для товаров не из заказа ничего не происходит.
- **Количество > 0** создаёт или заменяет строку для каждого товара с этим количеством и типом цены.
- **Скидка:**
  - перезаписывается, если `discountEdit` включён И (редактируется один товар ИЛИ ТП изменил скидку);
  - иначе существующие скидки строк сохраняются, поэтому пакетное редактирование без изменения скидки сохраняет скидку каждой строки.
- Черновик сохраняется сразу, в том числе когда удалена последняя строка. Выбор очищается.

---

## 10. Экран черновика

> Компоновка экранов, навигация, элементы управления и визуальный дизайн — решение целевой команды. В разделе перечислено только то, что ТП должен видеть и уметь делать, и действующие правила.

ТП ДОЛЖЕН иметь возможность:

- **Видеть контекст:** название, публичное название и адрес ТТ; статус черновика (ожидает отправки: «Ожидает отправки»; отклонён: сообщение об отказе).
- **Действовать с черновиком:**
  - открыть реквизиты (§7);
  - открыть каталог — только когда черновик готов (§6.3);
  - отправить — только когда черновик можно отправить (§6.3) и он сейчас не отправляется;
  - получить PDF — только когда черновик готов;
  - удалить черновик (§6.4).
- **Видеть строки, сгруппированные по наличию** на выбранном складе, где отсутствующий остаток считается 0:

  | Группа | Условие |
  |---|---|
  | «Добавленные товары» | остаток > 0 И кол-во ≤ остаток |
  | «Доступно частично» | остаток > 0 И кол-во > остаток |
  | «Нет на остатке» | остаток = 0 |

- **Видеть по каждой строке:**
  - название и код;
  - цену за единицу;
  - скидку на товар (при `discountEdit` и > 0);
  - заказанное количество относительно остатка, с признаком, покрывает ли остаток заказ;
  - сумму строки (со скидкой) и НДС строки.

  Недоступные строки обрабатываются по R-DATA-7.
- **Менять строки:**
  - редактировать строку через ввод количества (§9.6), в том числе когда товара нет на остатке; количество 0 удаляет строку;
  - удалить строку. Это СЛЕДУЕТ сделать с подтверждением или с возможностью отмены.
- **Видеть итоги заказа:** Σ количества, число строк, Σ сумм строк, Σ НДС строк.

Пустой черновик сообщает об этом («Нет товаров в черновике.») и подсказывает, как добавить товары.

---

## 11. Расчёты

Все денежные вычисления используют **десятичную арифметику**, никогда не двоичную с плавающей точкой, с округлением **половины от нуля** до 0.01. Промежуточные деления (НДС) вычисляются как минимум с 10 знаками после запятой до округления.

### 11.1 Цена за единицу

`unitPrice = catalog price of line.product under line.priceType`

Цена живая (из текущего каталога) и включает НДС.

### 11.2 Сумма строки со скидкой

Скидки на заказ и на строку **применяются последовательно (мультипликативно)**. Результат округляется **за единицу** до копеек, затем умножается на количество:

```
od = orderDiscount% or 0
ld = lineDiscount% or 0
discountedUnit = round_to_0.01( unitPrice × (100 − od)/100 × (100 − ld)/100 )
lineSum        = discountedUnit × quantity
```

Пример: unitPrice = 100.00, od = 10, ld = 5 → discountedUnit = 85.50; при кол. 3 lineSum = 256.50.

### 11.3 Значения скидки

- Диапазон 0–99 включительно, с шагом 0.5. Десятичный разделитель — «,» или «.».
- Шаблон: 1–2 цифры целой части, необязательная дробная часть.
- Пусто или 0 означает **без скидки**. Значение хранится как отсутствующее и не отправляется.
- Сообщение проверки: «Укажите скидку от 0 до 99 с шагом 0,5%».
- Отображение: «10%» для целых значений, «7.5%» в остальных случаях.

### 11.4 НДС (выделяется из суммы с НДС)

```
vat(amount) = amount / (1 + 0.22) × 0.22
```

- НДС строки = round_to_0.01(vat(lineSum)).
- НДС заказа = Σ округлённых НДС строк. Он считается по строкам и затем суммируется, а не от итога, чтобы отображаемые НДС строк складывались в отображаемый итог.

### 11.5 Итоги

| Итог | Формула |
|---|---|
| Общее количество | Σ кол. |
| Позиции | число строк |
| Общая сумма | Σ lineSum |
| Общий НДС | Σ vat(lineSum) |
| Общий вес | Σ веса строк. Используется только в PDF. Вес строки черновика = вес товара × кол. Для отправленных заказов вес строки поставляет бэкенд. |

### 11.6 Сервер — источник истины

Отправка **не содержит цен и сумм**. Цены заказу назначает бэкенд. Итоги на клиенте носят информационный характер.

---

## 12. Отправка

### 12.1 Содержимое отправки

**Заголовок:**

- склад;
- тип цены заказа;
- договор;
- дата доставки (только дата);
- способ доставки (если включён и задан);
- участие в акции (да/нет, отправляется всегда; «нет», если вместо этого используется промо-акция);
- промо-акция (если выбрана);
- скидка на заказ (только если > 0);
- комментарий (только если не пустой);

**Строки:** товар, количество, тип цены строки, скидка строки (только если > 0). Количество всегда > 0.

Поля, чей параметр (§4) выключен, никогда не отправляются.

**Ключ идемпотентности (ДОЛЖНО).** Каждый черновик несёт сгенерированный клиентом UUID — **идентификатор отправки**.

- Он генерируется при создании черновика и отправляется при каждой попытке.
- Бэкенд ДОЛЖЕН считать повторный идентификатор отправки тем же заказом: вернуть существующий заказ и не создавать дубликат.
- **Неоднозначный исход:** бэкенд мог принять заказ, но приложение не получило подтверждения (например, таймаут после отправки запроса). В этом случае идентификатор отправки сохраняется, и любое последующее редактирование показывает предупреждение: «Этот заказ, возможно, уже получен. Изменения, внесённые сейчас, могут быть проигнорированы.» (новое)
- После **однозначного отказа** (типизированная ошибка сервера) идентификатор отправки генерируется заново, чтобы исправленный заказ был принят как новый.

Визит **не** указывается.

### 12.2 Сценарий отправки (нажата кнопка)

1. Черновик переходит в состояние **«Отправляется»**, показывается индикатор прогресса.
2. Исходы:
   - **Принят:**
     - удалить черновик;
     - закрыть экран черновика;
     - показать «Заказ отправлен» (новое), с номером заказа на сервере, если он есть.
   - **Бэкенд недоступен или исход неизвестен:** черновик переходит в состояние **«Ожидает отправки»** (§6.1). Показать «Заказ сохранён и будет отправлен автоматически» (новое), затем закрыть экран. Доставкой занимается целевое приложение (§12.3).
   - **Отклонён:** оставить черновик на экране с неизменным содержимым, перевести его в состояние «Отклонён» (§6.1) и показать ошибку. Известные отказы:

     | Условие на сервере | Сообщение |
     |---|---|
     | Дата доставки не в будущем | «Дата доставки должна быть в будущем» |
     | Общая ошибка проверки | «Сервер отклонил заказ. Проверьте данные заказа и попробуйте снова.» |
     | Любая другая однозначная ошибка | «Не удалось отправить заказ. Попробуйте ещё раз.» (новое) |

     Ошибки сервера на уровне поля или строки СЛЕДУЕТ показывать рядом с проблемным полем или строкой.

### 12.3 Гарантии доставки (бизнес-результаты)

Как и когда доставляются черновики, ожидающие отправки (автоматически, по расписанию, по действию пользователя, вместе с другими данными), — решение целевой команды. Решение ДОЛЖНО обеспечивать следующие результаты:

- **P1. Ничего не теряется.** Каждое нажатие «Отправить» завершается ровно одним из состояний: «Отправлен», «Отклонён» (видно ТП) или «Ожидает отправки». Черновики, ожидающие отправки, хранятся, пока не будут доставлены или удалены ТП.
- **P2. Ничего не дублируется.** Каждая попытка доставки несёт идентификатор отправки черновика (§12.1), поэтому повторные попытки никогда не создают второй заказ.
- **P3. Актуальное содержимое с повторной проверкой.** Черновик, ожидающий отправки, доставляется с актуальными заголовком и строками, заново проверенными непосредственно перед доставкой. Если его больше нельзя отправить (§6.3), он не доставляется, остаётся в состоянии «Ожидает отправки» и показывает «Этот черновик больше нельзя отправить — откройте его и проверьте данные» (новое).
- **P4. Отказ виден.** Отказ сервера во время доставки переводит черновик в состояние «Отклонён» с теми же сообщениями, что в §12.2.
- **P5. Наглядность.** ТП всегда видит, какие черновики ожидают отправки (метка в списке «Черновики» и на экране черновика), а какие отклонены.
- **P6. Редактирование ожидающих черновиков.** Черновик, ожидающий отправки, можно открыть, редактировать, посмотреть в PDF и удалить. Пока идёт попытка доставки, он находится в состоянии «Отправляется», и редактирование заблокировано.
- **P7. Устойчивость.** Обслуживание локальных данных (обновления приложения, изменения каталога) НЕ ДОЛЖНО удалять черновики — ни ожидающие отправки, ни обычные.
- **P8. Независимость.** Заказы не ссылаются на визиты. Порядок доставки заказов относительно других данных — решение целевой команды.
- **P9.** Нажатие «Отправить» на черновике, ожидающем отправки, сразу запускает новую попытку (§12.2).

---

## 13. Список заказов

> Компоновка экранов, навигация, элементы управления и визуальный дизайн — решение целевой команды. В разделе перечислено только то, что ТП должен видеть и уметь делать, и действующие правила.

ТП видит свои черновики и свои отправленные заказы.

### 13.1 Черновики

- **По каждому черновику:** название ТТ, публичное название, адрес, статус (ожидает отправки или отклонён с причиной).
- **Порядок:** по последнему изменению, новые сверху. Пусто: «Нет созданных черновиков».
- **Действия:**
  - открыть черновик;
  - удалить черновик с подтверждением (§6.4);
  - удалить все черновики (§6.4).

### 13.2 Отправленные заказы

- **По каждому заказу:** название ТТ, адрес, дата заказа (бизнес-дата заказа, а не момент создания). Статус и сумму МОЖНО добавить.
- **Порядок:** по дате заказа, новые сверху. Загружаются постранично. Пусто: «Нет созданных заказов».
- **Открытие заказа:** показывает его детали (§13.3).
- **Источник:** бэкенд. Доступность без связи — решение целевой команды. Только что принятый заказ СЛЕДУЕТ показать при следующем открытии списка. Ошибка загрузки: «Не удалось загрузить отправленные заказы. Проверьте подключение к сети.»
- **Без изменений:** отправленные заказы нельзя редактировать, повторять, копировать или отменять из приложения.

### 13.3 Детали отправленного заказа

Открытие отправленного заказа показывает его детали только для чтения, по деталям заказа с бэкенда (B5):

- **Заголовок:** те же поля, что в заголовке PDF (§14): ID заказа, дата и время создания, ТТ, договор, контрагент, ответственный, дата и способ доставки, склад, тип цены, акция, скидка на заказ.
- **Строки:** **итоговые** позиции, если они есть и не пусты, иначе позиции **предзаказа**. По каждой строке: товар, количество, цена за единицу (уже со скидкой), скидка на товар (при `discountEdit`), сумма, НДС, вес.
- **Итоги:** Σ количества, Σ суммы, Σ НДС, Σ веса.
- Смысл цены и суммы — как в PDF отправленного заказа (§14): скидки повторно не применяются.
- **Действие «PDF»:** открывает PDF заказа (§14).
- Доступность без связи — решение целевой команды. Ошибка загрузки: «Не удалось загрузить детали заказа. Проверьте подключение к сети.»

---

## 14. Документ заказа (PDF)

ТП может сформировать PDF готового черновика (из черновика) или отправленного заказа (из его деталей, §13.3), просмотреть его и поделиться им. «Поделиться» покрывает также печать и сохранение.

Вёрстка и оформление документа — решение целевой команды. Правила содержания ниже обязательны.

| | PDF черновика | PDF отправленного заказа |
|---|---|---|
| Условие | черновик готов | нет |
| Данные | черновик, его строки, названия из каталога, договор и контрагент, вошедший ТП как «Ответственный» | детали заказа с бэкенда. Доступность без связи — решение целевой команды. Ошибка загрузки: «Не удалось загрузить детали заказа. Проверьте подключение к сети.» |
| Строки | текущие строки черновика | **итоговые** позиции, если они есть и не пусты, иначе позиции **предзаказа** |

Если сформировать документ не удалось, ТП видит «Не удалось сформировать документ» (новое).

**Поля заголовка:**

| Поле | Показывается |
|---|---|
| ID заказа, дата и время создания | только для отправленных заказов |
| Код ТТ, название ТТ, адрес | всегда |
| Договор, контрагент | всегда |
| Ответственный (имя ТП) | всегда |
| Дата доставки | всегда |
| Способ доставки | `deliveryTypeEnabled` и значение задано |
| Склад, тип цены | всегда |
| Акция: название промо-акции, если есть, иначе да/нет | всегда |
| Скидка на заказ | `discountEdit` и > 0 |

**Строки:**

- **Колонки:** номер строки, товар, количество (шт.), цена за единицу, скидка на товар (только при `discountEdit`), НДС (22%), сумма, вес (кг).
- **Итоги:** Σ количества, Σ НДС, Σ суммы, Σ веса.
- **Деньги:** 2 знака после запятой.

**Смысл цены и суммы:**

- **Черновик:** цена — цена за единицу без скидки («цена по прайсу»), сумма — сумма строки со скидкой (§11.2).
- **Отправленный заказ:** цена строки с бэкенда **уже со скидкой** («цена со скидкой»), поэтому сумма = цена × кол-во. Скидки показываются только для справки, и их НЕ ДОЛЖНО применять повторно.
- Подпись колонки цены ДОЛЖНА явно показывать, какая из двух цен выведена.

Все подписи и значения (включая да/нет) ДОЛЖНЫ быть локализованы.

---

## 15. Связанные фичи (точки интеграции)

| Фича | Связь |
|---|---|
| **Визиты** | «Создать заказ» доступно в действиях визита. Заказы используют договоры ТТ и поставляемые бэкендом «последний использованный договор / склад» (B2). Заказ можно создать из любого визита, который ТП может провести. Если анкета визита содержит **вопрос со ссылкой на товары**, визит НЕ ДОЛЖЕН начинаться, пока каталог не доступен (R-DATA-1). Сообщение: «Товары для анкеты недоступны. Повторите попытку позже.» (новое) Обеспечение доступности каталога НЕ ДОЛЖНО удалять черновики. |
| **Анкеты** | Выбор товаров в анкетах переиспользует этот каталог (товары, дерево групп) и фильтр по группам. Необязательно, только если в целевом приложении есть анкеты. |
| **Карточка визита** | Показывает поставляемый бэкендом признак «заказ оформлен: да/нет». |
| **Дашборд** | Пункт «Заказы». |

---

## 16. Известные проблемы эталонной реализации (не копировать)

> **Справочное приложение.** Основная часть спецификации нормативна и уже описывает задуманное поведение. Эта таблица лишь перечисляет, где эталонное приложение отличается, чтобы никто не «исправил» спецификацию обратно под него.

| # | Поведение эталона | Раздел спецификации |
|---|---|---|
| K1 | Обновление данных приложения и «Удалить все черновики» стирают **все черновики, включая неотправленные, ожидающие доставки, и весь каталог**. | §6.4, P7 |
| K2 | Нет ключа идемпотентности, поэтому таймаут после принятия или неудачное локальное удаление приводят к дубликатам заказов. | §12.1 |
| K3 | Отклонённый черновик, ожидающий доставки, никогда не убирается из очереди, поэтому проваливается при каждой попытке. | §6.1 «Отклонён», P4 |
| K5 | Успешная отправка показывает «Черновик заказа удален». | §12.2 |
| K6 | Сегодняшнюю дату можно выбрать как дату доставки, но сервер её отклоняет. Прошедшая дата оставляет черновик «готовым». | §6.3, §7.4 |
| K7 | Детали серверной проверки отбрасываются. | §12.2 |
| K8 | Пустой комментарий отправляется как "". | §7 строка 11, §12.1 |
| K9 | Неактивные договоры можно выбрать. Договор, исчезнувший у ТТ, остаётся выбранным. | §7.3 |
| K10 | Удалённые на сервере товары, записи остатков и склады сохраняются локально. | R-DATA-5 |
| K11 | Удаление свайпом без подтверждения. | §6.4 |
| K12 | Удаление последней строки в каталоге не сохраняется. | §9.6 |
| K13 | Итоги каталога суммируют только видимые товары. | §9.1 |
| K14 | «Выбрать все» останавливается на первом товаре без остатка. | §9.6 |
| K15 | Количество 0 на экране черновика оставляет строку с кол. 0, которая затем отправляется. У количества нет явной проверки ≥ 0. | §9.6, §10, §12.1 |
| K16 | Список отправленных при каждом открытии загружает все страницы с полными деталями. | §13.2 |
| K17 | В PDF нет названия ТТ. | §14 |
| K18 | Столбец «Цена» в PDF имеет разный смысл для черновиков и для отправленных заказов. | §14 |
| K19 | Подписи PDF и Да/Нет для акции жёстко заданы на русском. | §14 |
| K20 | Очистка поиска сбрасывает фильтры, не относящиеся к группам. | §9.5 |
| K21 | Одна некорректная цена делает недействительным весь каталог. | R-DATA-6 |
| K22 | Удаление черновика оставляет после себя данные ТТ, относящиеся к черновику (индивидуальные цены). | §6.1 |
| K23 | Ошибка PDF черновика оставляет спиннер навсегда. | §14 |
| K24 | Строка, у которой пропала цена, роняет экран. | R-DATA-7 |
| K25 | Строки с количеством выше остатка нельзя отредактировать, потому что предзаполненное количество не проходит проверку. | §9.6 |
| K26 | Повторное редактирование строки сбрасывает вручную выбранный тип цены на определённый автоматически. | §8, §9.6 |
| K27 | НДС считается в двоичной арифметике с плавающей точкой, а НДС строк не округляется перед суммированием. | §11.4 |
| K28 | Отложенная доставка перечитывает строки, но использует устаревшую копию заголовка. | P3 |
| K29 | Выбор договора может установить тип цены, неизвестный в каталоге (когда редактирование типа цены разрешено). | §7.3 |

---

## 17. Вне рамок / заглушки

Присутствует в эталонном приложении, но исключено из этой спецификации — либо как нефункциональные заглушки, либо как сознательно исключённое из рамок. **Не реализовывать**:

- «План на визит 0.00 / 0.00» в панели итогов каталога (заглушка).
- «Бонус-скидка 0.000%» в строках каталога при выключенном `discountEdit` (жёстко задано).
- Табличный режим отображения каталога и черновика (мёртвый код).
- Фильтры конкретной ТТ (заданные сервером наборы товаров с цветовой маркировкой), фильтр MML по периоду закупки, признаки товаров MML/новинка/окупаемость, история закупок товаров по ТТ.
- Импорт файла заказа из Excel, включая привязку к «исходному заказу» и раздел PDF «предварительный заказ».
- Экран просмотра «Остатки продукции на складе» (только для чтения).
- Раздел «История заказов» в карточке ТТ.
- Mock-модуль «Демо заказы».

---

## 18. Необходимые возможности бэкенда

Это абстрактные операции. Эндпоинты, транспорт, а также кэширование и синхронизацию проектируйте свободно.

| # | Операция | Вход | Выход |
|---|---|---|---|
| B1 | Получить каталог | нет (текущий пользователь) | товары (цены, остатки по складам, связи с группами), группы, типы цен, склады |
| B2 | Получить данные заказа ТТ | ТТ | договоры (+контрагент, тип цены по умолчанию, склад по умолчанию, активность, индивидуальные цены), промо-акции (id, название, начало, окончание), выходные дни (список календарных дат), последний использованный договор и склад |
| B3 | Отправить заказ | §12.1 + идентификатор отправки | id и номер заказа. Повторный идентификатор отправки возвращает существующий заказ (идемпотентно). Типизированные отказы: дата не в будущем, ошибки проверки по полям и строкам |
| B4 | Список заказов ТП | курсор страницы | id, ТТ (id, название, код, адрес), дата заказа, дата создания, дата доставки (и, опционально, статус, сумма) |
| B5 | Получить детали заказа | id заказа | заголовок (договор, контрагент, тип цены, склад, ТП, дата и способ доставки, признак акции, скидка), позиции предзаказа и итоговые позиции (id, название, кол., цена уже со скидкой, вес, скидка) |
| B6 | Конфигурация тенанта | — | параметры из §4 |
| B7 | Права пользователя | — | «заказы включены», «может создавать заказы» |

---

## 19. Сообщения для пользователя

Ниже — русские тексты (из `ru.json` либо новые, помеченные «(новое)»). Канонические английские тексты — в английской версии; при локализации сохраняйте смысл.

| Контекст | Текст |
|---|---|
| Каталог недоступен | Данные заказов сейчас недоступны (новое) |
| Данные ТТ недоступны | Данные торговой точки сейчас недоступны (новое) |
| Цены изменились | Внимание: Цены на товары обновлены. Пожалуйста, проверьте данные в черновиках заказов. |
| Реквизиты не заполнены | Реквизиты заказа не заполнены |
| Пустой черновик | Нет товаров в черновике. |
| Подтверждение удаления черновика | Вы действительно желаете удалить черновик заказа? |
| Подтверждение удаления всех | Вы действительно желаете удалить все черновики заказов? |
| Черновик удалён | Черновик заказа удален |
| Заказ отправлен | Заказ отправлен (№ {number}) (новое) |
| Общая ошибка отправки | Не удалось отправить заказ. Попробуйте ещё раз. (новое) |
| Возможно, уже получен | Этот заказ, возможно, уже получен. Изменения, внесённые сейчас, могут быть проигнорированы. (новое) |
| Ошибка локального сохранения | Не удалось сохранить изменения (новое) |
| Нет договоров | У этой торговой точки нет договоров. Создать заказ невозможно. (новое) |
| Договор исчез | Выбранный договор больше недоступен. Выберите другой договор. (новое) |
| Недоступная строка | Недоступно (новое) |
| Ошибка генерации PDF | Не удалось сформировать документ (новое) |
| Массовое удаление при наличии ожидающих | {n} из них ожидают отправки и будут потеряны. (новое) |
| Переход в ожидание отправки | Заказ сохранён и будет отправлен автоматически (новое) |
| Метка ожидания | Ожидает отправки (новое) |
| Больше нельзя отправить | Этот черновик больше нельзя отправить — откройте его и проверьте данные (новое) |
| Отказ по дате | Дата доставки должна быть в будущем |
| Общий отказ | Сервер отклонил заказ. Проверьте данные заказа и попробуйте снова. |
| Тип цены не определён | Не удалось определить тип цены для выбранных товаров. Пожалуйста, добавьте нужные товары по-одному. |
| Нет на остатке | Товар закончился |
| Проверка скидки | Укажите скидку от 0 до 99 с шагом 0,5% |
| Пустые списки | Нет созданных черновиков / Нет созданных заказов / Нет элементов для отображения |
| Ошибка списка отправленных | Не удалось загрузить отправленные заказы. Проверьте подключение к сети. |
| Ошибка PDF | Не удалось загрузить детали заказа. Проверьте подключение к сети. |
| Анкета заблокирована | Товары для анкеты недоступны. Повторите попытку позже. (новое) |
| Группы по наличию | Добавленные товары / Доступно частично / Нет на остатке |
| Фильтры | Скрыть товары без остатка |

---

## 20. Критерии приёмки

Каждый критерий записан в форме Дано / Когда / Тогда.

**Черновик и реквизиты**

1. Дано: ТТ без черновика; когда ТП нажимает «Создать заказ», тогда создаётся черновик с предзаполненными последним договором и складом ТТ (если они всё ещё действительны). Повторное открытие возвращает тот же черновик.
2. Дано: `allowPriceTypeEdit` = выкл; когда ТП выбирает договор C, тогда тип цены становится типом по умолчанию договора C и доступен только для чтения.
3. Дано: существующие строки; когда ТП меняет договор или тип цены, тогда существующие строки сохраняют свои типы цен и количества.
4. Дано: у ТТ выходной день D; когда ТП открывает выбор даты доставки, тогда D, сегодняшнюю и прошедшие даты выбрать нельзя. Дано: черновик, сохранённая дата доставки которого прошла; тогда «Отправить» недоступна, а «Реквизиты» подсвечивают дату.
5. Дано: в черновике не заполнен какой-либо обязательный реквизит; когда ТП пытается открыть каталог или PDF, тогда показывается «Реквизиты заказа не заполнены». «Отправить» остаётся недоступной.

**Цены**

6. Дано: договор с индивидуальной ценой «группа G → тип цены P» и товар X в G с ценой по P; когда X добавляется, тогда строка использует P.
7. Дано: договор с индивидуальными ценами «товар X → P» и «группа G → Q», где X ∈ G; когда X добавляется, тогда строка использует P (товар важнее группы).
8. Дано: товар X без цены по определённому типу; когда ТП добавляет X, тогда показывается оповещение «Не удалось определить тип цены…» и ничего не добавляется.
9. Дано: цена 100.00, скидка на заказ 10%, скидка на строку 5% и количество 3; тогда сумма строки 256.50, а НДС строки 46.25 (256.50 / 1.22 × 0.22 = 46.254…).
10. Дано: ввод скидки «7,5»; тогда он принимается как 7.5%. «7.3» и «100» отклоняются с сообщением проверки скидки.

**Каталог**

11. Дано: склад W; тогда выводятся только товары с записью остатка на W, отсортированные по названию.
12. Дано: товар с остатком 0 на W; когда ТП нажимает на него, тогда показывается «Товар закончился».
13. Дано: выбраны товары A (остаток 5) и B (остаток 3); когда ТП вводит количество 4, тогда проверка не проходит (максимум 3).
14. Дано: отмеченная родительская группа; тогда выводятся товары, напрямую связанные с ней или с любым из её потомков.

**Отправка и доставка**

15. Дано: бэкенд недоступен; когда ТП нажимает «Отправить», тогда черновик переходит в состояние «Ожидает отправки», показывается «Заказ сохранён и будет отправлен автоматически», список «Черновики» помечает его как ожидающий отправки, и он переживает перезапуск приложения.
16. Дано: черновик в состоянии «Ожидает отправки»; когда он позже доставлен и принят, тогда черновик удаляется, а заказ появляется в списке «Отправленные».
17. Дано: отказ сервера «дата не в будущем»; тогда черновик остаётся без изменений с сообщением «Дата доставки должна быть в будущем».
18. Дано: 2 черновика, ожидающих отправки, один из которых до доставки стало нельзя отправить; тогда другой доставляется и удаляется, а первый не доставляется, остаётся в состоянии «Ожидает отправки» и показывает «Этот черновик больше нельзя отправить…».
19. Дано: таймаут после того, как сервер принял заказ; когда заказ отправляется повторно, тогда дубликат заказа не создаётся (ключ идемпотентности).
20. Дано: изменение каталога, пока есть черновики, ожидающие отправки; тогда эти черновики по-прежнему существуют.
21. Дано: успешная отправка; тогда черновик исчезает из списка «Черновики», а заказ появляется в списке «Отправленные».

**PDF**

22. Дано: отправленный заказ с итоговыми позициями; тогда таблица PDF показывает итоговые позиции. Если итоговые позиции пусты, показываются позиции предзаказа.
23. Дано: отправленный заказ с серверной ценой 85.50 и скидкой на строку 5%; тогда сумма строки в PDF = 85.50 × кол. Скидка повторно не применяется.
24. Дано: детали отправленного заказа не удаётся загрузить; когда ТП открывает заказ, тогда показывается «Не удалось загрузить детали заказа. Проверьте подключение к сети.» вместо бесконечной загрузки.

**Дополнительная устойчивость**

25. Дано: строка черновика, чей товар потерял цену после обновления каталога; тогда строка показывает «Недоступно», исключается из итогов, а «Отправить» недоступна, пока строка не исправлена или не удалена. Приложение не падает.
26. Дано: черновик, ожидающий отправки, отклонён сервером во время доставки; тогда он переходит в состояние «Отклонён», больше не ожидает отправки, а список «Черновики» показывает предупреждающую метку с причиной.
27. Дано: строка с кол. 10 и остатком на складе 4 (после смены склада); когда ТП открывает её, тогда предзаполненное 10 корректно, 8 принимается, а 11 отклоняется.
28. Дано: выбранный договор удалён у ТТ на бэкенде; когда «Реквизиты» загружают данные ТТ, тогда договор сбрасывается, черновик не готов и показывается «Выбранный договор больше недоступен…».
29. Дано: строка с вручную выбранным типом цены P (allowPriceTypeEdit вкл); когда ТП повторно открывает строку, тогда P выбран заранее.
30. Дано: подтверждено «Удалить все черновики»; тогда все черновики удалены, а каталог не затронут.
31. Дано: отправленный заказ; когда ТП открывает его из списка «Отправленные», тогда показываются его детали (заголовок, строки, итоги), а действие «PDF» открывает PDF заказа.
