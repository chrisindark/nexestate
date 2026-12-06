# ADR 0002: Vertical-Specific Extensions to the POS/Inventory Core

## Status
Accepted — architecture only. No implementation is authorized by this record.

## Date
2026-12-06

## Context
Nexestate currently serves a property-first owner workflow with operational
modules, including a cafe/POS flow (Phase 6A/6B of `ROADMAP.md`). The owner
wants the same deployment to also support other physical businesses — notably
automobile parts and computer accessories/laptops/hardware — with the explicit
preference that different businesses keep separate tables rather than being
folded into one generic POS table.

Facts in the current schema (`apps/api/migrations/`):

- `businesses` is organization-scoped and carries `business_type`, GSTIN,
  address and state (`001`, `017`).
- `products`, `sales_orders`, `sales_order_items`, `inventory_transactions`,
  `otc_items` and GST invoices are all keyed by both `business_id` and
  `organization_id`; SKUs are unique per business (`001`, `008`–`010`, `017`).
- The schema already separates concerns by table rather than overloading one
  table: `otc_items` are separate from `products`, `otc_item_recipes` maps menu
  items to ingredients, `barcode_reference` is a shared lookup, and GST invoice
  data is separate from the order header (`009`, `013`, `017`).
- A `pos_only` onboarding preset creates a standalone business and hides
  property routes (`apps/api/src/organizations/organizations.controller.ts`,
  `apps/property-web/src/lib/workspace-access.ts`), so a parts or computer shop
  does not need property/rental data to use POS.
- `BusinessType` is currently `retail_fmcg | food_beverage | lodge | dormitory |
  service | other` (`packages/types/src/index.ts`). `AppModuleKey` has no
  per-industry module; access can already be scoped to a business
  (`ScopeType = 'organization' | 'property' | 'business'`).
- Gaps for a real ERP: there is no supplier master or purchase order (only a
  `supplier_name` string on `inventory_transactions`, `013`), no serial/IMEI or
  warranty tracking, one `current_stock` integer per product with no location
  dimension, no fitment/vehicle data, no repair job cards, and no customer price
  lists or credit terms.
- `barcode_reference` is populated from food-product datasets, so it is not a
  useful catalog source for parts or laptops; `products.barcode` itself accepts
  any EAN/UPC/custom value.

## Decision

### 1. Keep one shared transactional spine
Do not fork the POS stack per industry. `organizations`, `businesses`,
`products`, `sales_orders`, `sales_order_items`, `inventory_transactions`,
`otc_items`, GST invoices and the `finance` ledger remain the single source of
truth for common operations, authorization and reconciliation. Each business
already has its own rows in those tables, which satisfies the requirement to
keep businesses separate.

### 2. Add vertical extension tables, keyed to the spine
Industry-specific facts live in dedicated tables that reference the shared
rows. Every such table carries `organization_id` and `business_id` and
references either `products.id` or `sales_order_items.id`, as appropriate:

- Auto parts: `auto_part_details` (part number, OEM/aftermarket, warranty
  months, HSN/SAC) and `auto_fitment` (make, model, variant, year range).
- Computer/hardware: `electronics_product_details` (specification fields,
  warranty months) and `serialized_units` (serial/IMEI, status, warranty dates,
  linked sales-order line).
- Repairs/warranty, only if needed: `rma_cases`, `job_cards`, job-card lines.
- Shared purchasing capability, keyed by business rather than duplicated per
  vertical: `suppliers`, `purchase_orders`, `purchase_order_items`,
  `goods_receipts`.
- Multi-location, only if needed: `stock_locations`, `stock_transfers`.

An extension table is 1:1 or 1:N with a spine row; it never replaces the spine
row. Free-form specifications may use a `jsonb` column for display, but fields
that are filtered, sorted, constrained or reported on get real columns and
indexes.

### 3. Extend existing enums and reuse the `pos` module
Add `auto_parts` and `computer_hardware` to `BusinessType` with corresponding
UI metadata and receipt titles. Add focused onboarding presets if the default
flow needs different setup steps. Reuse the existing `pos` module and
business-scoped access rather than adding a new `AppModuleKey`; a new module is
only justified if a vertical needs separate navigation and permissions.

### 4. Reuse checkout, extend line-item capture
POS checkout stays shared. Auto parts add a fitment/part-number lookup step;
electronics add serial capture. Dashboard/report sections for each vertical
must be backed by real queries over the extension tables, never by mock data.

### 5. Non-negotiable invariants for every new table
- `organization_id` on every row, RLS policy and grants to `nexestate_app`.
- All reads/writes go through `DatabaseService` tenant transactions; no
  client-supplied organization ID is trusted.
- DTO validation on all inputs; additive migrations; tests covering success,
  failure and cross-organization denial.
- Money stays integer paise; timestamps are persisted consistently and shown
  in `Asia/Kolkata`; dependency versions stay exactly pinned.

## Alternatives Considered

1. **One generic POS table with JSON attributes for every vertical.** Rejected:
   loses constraints and indexes, accumulates nullable columns, and couples
   unrelated domains.
2. **A complete separate POS stack per vertical** (for example
   `auto_sales_orders`, `laptop_sales_orders`). Rejected: duplicates
   authorization, finance reconciliation, receipts, void/refund logic and
   reporting, which will drift.
3. **EAV or JSONB-only catalog.** Rejected as the primary model: no database
   constraints and poor reporting. Limited `jsonb` is acceptable only for
   non-queried specification display fields.

## Consequences

- Positive: clear ownership per domain, full reuse of tenant isolation and
  finance reconciliation, per-business table separation, and additive
  migrations that do not disturb existing cafe/POS data.
- Negative: vertical screens must join spine and extension tables; more
  migrations, DTOs and tests per vertical; service-layer orchestration is
  needed to write a spine row and its extension atomically.
- `barcode_reference` remains a food-oriented convenience; parts and laptop
  catalogs use custom barcodes/part numbers on `products` and extension tables.

## Deferred (not decided here)
Supplier master ownership, fitment data source, serial capture point (receipt
vs sale), warranty registration flow, multi-location necessity, exact HSN/SAC
mapping, and whether a workshop/repair module is in scope. These need owner and
accountant input before implementation.

## Implementation Sequence (future work only)
1. Enums, UI metadata and the two catalog extension tables with CRUD/DTOs.
2. Supplier and purchase-order flow with stock receipts.
3. Serial/IMEI, warranty and fitment capture in checkout.
4. RMA/job cards if repairs are required.

Each slice must be independently reviewable and pass the repository's
verification gates. This ADR does not authorize starting any slice; roadmap
order and the current P0 items remain authoritative.
