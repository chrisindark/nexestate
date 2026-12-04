# Posnic (`POS/`) Feature Adoption & Development Tracker

> **Status:** Active Backlog (Reference repository reviewed and removed)
> **Source Evaluated:** `Posnic/POS` (`v1.9.2`, `develop` @ `09f5a63e`, Electron + Express 5 + MongoDB/Mongoose)
> **Target System:** Nexestate (`apps/api` NestJS v12 + `apps/property-web` Next.js 16 + PostgreSQL/Supabase)
> **Companion Tracker:** [`docs/opensourcepos-feature-adoption.md`](./opensourcepos-feature-adoption.md)
> **Last Updated:** 29 November 2026

---

## 1. Purpose & Licensing Note

`Posnic/POS` was cloned temporarily into `POS/` to review an India-first retail and restaurant/café POS system, compare its operational workflows against Nexestate's modules and [`roadmap.md`](../roadmap.md), and document features worth adopting into Nexestate before removing the reference folder.

* **Why a clean adoption plan instead of direct code reuse:** Posnic is Electron + Express 5 (CommonJS) + MongoDB/Mongoose + jQuery/Bootstrap HTML, whereas Nexestate is a TypeScript Next.js + NestJS v12 modular monolith backed by PostgreSQL/Supabase with strict `organization_id` RLS, integer paise arithmetic, and immutable financial reversal rules.
* **Strict Licensing Boundary (`AGPL-3.0-only`):** Posnic's source is licensed under **GNU AGPL-3.0-only** (with bundled MongoDB Community Server under SSPL-1.0). **Do not copy Posnic source files or functions verbatim into Nexestate.** All items below capture *product requirements, UX workflows, and domain rules* to be designed and implemented cleanly from scratch in Nexestate.

---

## 2. Already Implemented in Nexestate (Do Not Re-Build)

As of migrations `001`–`010`, Nexestate **already implements** these core retail/POS capabilities:

| Capability | Existing Nexestate Implementation |
| :--- | :--- |
| **Product Catalog, MRP, GST %, HSN/SAC** | `apps/api/migrations/009_pos_mrp_gst_and_barcode_reference.sql`, `apps/api/src/inventory/` (`cost_price_paise`, `mrp_paise`, `selling_price_paise`, `gst_rate_bps`, `tax_inclusive`, `hsn_sac_code`, `brand`, `pack_size`) |
| **Inventory Stock-Up & Audit Ledger** | `InventoryView.tsx` + `InventoryService` (`createProduct`, `updateProduct`, `adjustStock` with `STOCK_IN` / `STOCK_OUT` / `DAMAGE` / `ADJUSTMENT`, `low_stock_threshold`) |
| **CSV Bulk Import & Cross-Business Copy** | `InventoryController` (`import-template.csv`, `products/bulk-import`, `products/copy`) + `barcode_reference` lookup table |
| **HID + Camera Barcode Scanning** | `useBarcodeScanner.ts` (keyboard-wedge scanner), `CameraBarcodeModal.tsx` (camera scan), `InventoryController` (`:businessId/scan/:barcode`) |
| **Saved OTC / Non-Barcoded Quick Items** | `008_pos_otc_and_ledger.sql`, `010_pos_otc_items.sql`, `PosController` (`otc-items` CRUD + `custom_otc` checkout items) |
| **POS Checkout, Voiding & Printable Receipt** | `PosView.tsx`, `PosOrdersView.tsx`, `PrintableReceiptModal.tsx`, `PosService` (atomic stock deduction, order void with stock restoration & Finance reversal) |
| **Finance Accounts, Ledger & Reconciliation** | `007_finance.sql`, `FinanceService` (accounts, categories, transfers, refunds, reversals, source reconciliation preventing double-counting) |
| **Daily Cash/UPI Summary** | `ExpensesService.getDayEndReconciliation` (opening cash + cash/UPI sales − cash/UPI expenses) |

> **Overlap with [`opensourcepos-feature-adoption.md`](./opensourcepos-feature-adoption.md):** Several foundational retail features (Batch Stock Receivings, Barcode Label Printing, Parked Orders, Split Payments, Customer/Khata Directory, GST Split & A4 Tax Invoice, Weighted Barcodes) were already captured in the OSPOS tracker. This document tracks **Posnic-specific capabilities** and **India-first café/hospitality/audit refinements** that extend or go beyond OSPOS.

---

## 3. Progress Tracker

| ID | Feature | Priority | Target Area | Relation to OSPOS Tracker | Status |
| :--- | :--- | :---: | :--- | :--- | :---: |
| **POSNIC-01** | Cash Register Shifts with Denomination Count & Immutable Z-Close | **P0** | POS / Finance | Upgrades `OSPOS-05` | `[ ] Not Started` |
| **POSNIC-02** | Café Menu Metadata, Dietary Marks (`Veg/Non-Veg/Egg/Vegan`) & Dayparts | **P0** | Inventory / Phase 6A Cafe | Posnic-only | `[ ] Not Started` |
| **POSNIC-03** | Kitchen Order Tickets (KOT) & Live Web KDS Board | **P1** | POS / Phase 6A Cafe | Extends `OSPOS-03` | `[ ] Not Started` |
| **POSNIC-04** | Spoilage / Wastage Workflow & Cycle-Count Stock Audits | **P1** | Inventory / Phase 6B | Posnic-only | `[ ] Not Started` |
| **POSNIC-05** | Multi-Barcode Aliases, Pack/Selling Units & Scan-to-Restock | **P1** | Inventory / POS | Extends `OSPOS-01`/`02` | `[ ] Not Started` |
| **POSNIC-06** | Guest Bill Splitting & Seat/Line Proportional Allocation | **P1** | POS / Cafe | Posnic-only | `[ ] Not Started` |
| **POSNIC-07** | QR Table / Lodge Room-Service Storefront & Folio Charge Link | **P2** | Phase 4 Lodge + Phase 6 Cafe | Posnic-only | `[ ] Not Started` |
| **POSNIC-08** | Paid-Bill / Payment Correction & Partial Item Return Workflows | **P2** | POS / Finance | Posnic-only | `[ ] Not Started` |
| **POSNIC-09** | GSTR-1 B2B JSON Export & Per-Head ITC Netting (`IGST→CGST→SGST`) | **P2** | Finance / Tax | Extends `OSPOS-09` | `[ ] Not Started` |
| **POSNIC-10** | Financial Invariant Checker (`money-invariants` Audit Suite) | **P2** | Cross-cutting / QA | Posnic-only | `[ ] Not Started` |
| **POSNIC-11** | Universal Command Palette (`Cmd/Ctrl+K`) | **P3** | Web UX | Posnic-only | `[ ] Not Started` |
| **POSNIC-12** | ESC/POS Thermal Receipt & KOT Bridge (58mm / 80mm + Cash Drawer) | **P3** | POS Hardware | Posnic-only | `[ ] Not Started` |

---

## 4. Detailed Feature Specifications (Cherry-Picked from Posnic)

### POSNIC-01 — Cash Register Shifts with Denomination Count & Immutable Z-Close
* **Posnic Reference:** `register.model.js`, `registers.routes.js`, `shifts.routes.js`, `business-register-close.js`.
* **Why Adopt (Extends `OSPOS-05`):** Beyond basic open/close totals, Posnic treats a closed register's Z-numbers (`closing_expected`, `closing_counted`, `over_short`) as **immutable once closed**, tracks mid-shift **cash-in / cash-out drawer movements** (petty cash drops, change top-ups), and captures **currency denomination counts** (`₹500 × N`, `₹200 × N`, etc.) to eliminate manual mental math errors at night.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `pos_register_shifts` (`id`, `organization_id`, `business_id`, `status` `open|closed`, `opened_at`, `closed_at`, `opened_by`, `closed_by`, `opening_float_paise`, `closing_expected_cash_paise`, `closing_counted_cash_paise`, `over_short_paise`, `expected_upi_paise`, `expected_card_paise`, `denomination_breakdown_jsonb`, `notes`).
    * `pos_cash_movements` (`id`, `organization_id`, `shift_id`, `direction` `in|out`, `amount_paise`, `reason`, `created_by`, `created_at`).
  * **Backend (`apps/api`):** Open shift guard (optional per business), cash-in/cash-out drawer endpoints, and an atomic `closeShift` transaction that snapshots expected vs. counted totals in `pos_register_shifts` so future order edits/voids never alter historical shift Z-reports.
  * **Frontend (`apps/property-web`):** Shift open/close drawer in `PosToolbar` / `ExpensesView` with an Indian Rupee denomination calculator (`₹500`, `₹200`, `₹100`, `₹50`, `₹20`, `₹10`, `₹5`, `₹2`, `₹1` coins).
* **Acceptance Criteria:**
  * [ ] Denomination input computes `closing_counted_cash_paise` deterministically in paise.
  * [ ] Mid-shift cash in/out entries adjust `closing_expected_cash_paise` and appear in the shift audit log.
  * [ ] Closed shift Z-numbers are immutable and never recomputed dynamically from mutated rows.

---

### POSNIC-02 — Café Menu Metadata, Dietary Marks (`Veg/Non-Veg/Egg/Vegan`) & Dayparts
* **Posnic Reference:** `item.model.js` (`diet`, `spice_choice`, `prep_note`, `prep_minutes`, `daypart_ids`, `show_on_menu`, `channel_off`, `channel_hours`, `food_tags`), `dish-icons.js`.
* **Alignment with Nexestate Roadmap:** Directly enriches **Phase 6A (Cafe Menu and Sales)** in `roadmap.md`.
* **Why Adopt:** In India, displaying `veg` / `non_veg` / `egg` / `vegan` marks on menus is both expected by guests and required by food-service norms. Dayparts (`Breakfast`, `Lunch`, `Evening`, `All Day`) prevent editing availability manually every shift, while `prep_note` ("Serve with mint chutney") and `prep_minutes` help kitchen staff without cluttering cashier notes.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * Extend `products` (or `cafe_menu_metadata` linked to `products`/`otc_items`) with: `diet` (`veg|non_veg|egg|vegan|unspecified`), `prep_note`, `prep_minutes`, `show_on_menu` (`BOOLEAN DEFAULT TRUE`), `spice_choice_enabled` (`BOOLEAN DEFAULT FALSE`), `daypart_ids` (`TEXT[]`), and `food_tags` (`TEXT[]`).
    * `business_dayparts` (`id`, `organization_id`, `business_id`, `name`, `start_time`, `end_time`, `is_active`).
  * **Frontend (`apps/property-web`):** Veg/Non-Veg/Egg dot indicator badges on `PosView` tiles, `otc_items`, and public/QR menus; filter by daypart or dietary tag.
* **Acceptance Criteria:**
  * [ ] Menu items and OTC items can optionally declare `diet`, `prep_note`, `prep_minutes`, and `daypart_ids`.
  * [ ] Items outside their active daypart or marked `show_on_menu = false` can be filtered/hidden on customer-facing menus while staying manageable in Inventory.

---

### POSNIC-03 — Kitchen Order Tickets (KOT) & Live Web KDS Board
* **Posnic Reference:** `src/kot-manager.js`, `api/src/routes/kitchen-board.routes.js`, `api/src/kitchen-board/`, `services/takeaway-number.js`, `services/kitchen-board.js`.
* **Alignment with Nexestate Roadmap:** Essential for **Phase 6A (Cafe Order Flow)** once dine-in/takeaway orders require kitchen preparation.
* **Why Adopt:** Separates **taking an order** from **preparing & settling it**. Posnic uses daily resetting KOT numbers, takeaway token numbers, per-line kitchen notes/spice choices, and a dedicated Kitchen Display System (KDS) board with state transitions (`queued → preparing → ready → served`).
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `kitchen_tickets` (`id`, `organization_id`, `business_id`, `sales_order_id`, `kot_number`, `token_number`, `service_type` `dine_in|takeaway|room_service`, `slot_label`, `status` `queued|preparing|ready|served|cancelled`, `created_at`, `ready_at`, `served_at`).
    * `kitchen_ticket_items` (`id`, `ticket_id`, `item_name`, `quantity`, `prep_note`, `spice_level`, `customer_note`, `status`).
  * **Backend (`apps/api`):** Auto-generate daily sequential `kot_number` (in `Asia/Kolkata` trading day) when firing an order (or parked order delta!) to kitchen; endpoints to list active tickets and transition ticket/item status.
  * **Frontend (`apps/property-web`):** Dedicated `/pos/[businessId]/kitchen` KDS board route (auto-refreshing/polling or SSE) with large touch cards, elapsed-time color cues vs. `prep_minutes`, and printable KOT slip view.
* **Acceptance Criteria:**
  * [ ] Submitting or holding a café order can fire a KOT with sequential daily KOT/token number.
  * [ ] Adding extra items to an open/parked table order fires an incremental KOT for only the newly added items.
  * [ ] Kitchen board transitions tickets cleanly (`queued → preparing → ready → served`) without blocking checkout.

---

### POSNIC-04 — Spoilage / Wastage Workflow & Cycle-Count Stock Audits
* **Posnic Reference:** `inventory-counts.routes.js`, `services/spoilage.js`, `services/spoilage-sheet.js`, `services/stock-count-sheet.js`, `services/mobile-inventory.js`.
* **Alignment with Nexestate Roadmap:** Directly implements **Phase 6B (Inventory: low-stock and wastage records)** in `roadmap.md`.
* **Why Adopt:** Posnic models physical **Stock Audits / Cycle Counts** (freeze/snapshot expected stock → enter physical counts via UI or CSV sheet → review variance → confirm/cancel) and **Spoilage / Wastage** as structured, reversible records rather than ad-hoc `DAMAGE` deltas.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `inventory_audit_sessions` (`id`, `organization_id`, `business_id`, `status` `draft|completed|cancelled`, `notes`, `created_by`, `confirmed_by`, `created_at`, `confirmed_at`).
    * `inventory_audit_lines` (`id`, `session_id`, `product_id`, `expected_stock`, `counted_stock`, `variance`, `cost_impact_paise`).
    * Extend wastage/spoilage entries with reason codes (`expired`, `damaged`, `kitchen_waste`, `spillage`) and optional reversal linkage.
  * **Frontend (`apps/property-web`):** "Stock Count" tab/modal inside `InventoryView` where staff can scan barcodes sequentially (`useBarcodeScanner` / `CameraBarcodeModal`) to increment counted quantities, view variance & ₹ cost impact, and post adjustments in one atomic batch.
* **Acceptance Criteria:**
  * [ ] Cycle count records expected vs. physical count and computes variance + ₹ cost impact.
  * [ ] Confirming an audit writes `ADJUSTMENT` `inventory_transactions` with `reference_id = audit_session_id`.
  * [ ] Spoilage/wastage entries track reason codes and cost value for Finance/Cafe margin reporting.

---

### POSNIC-05 — Multi-Barcode Aliases, Pack/Selling Units & Scan-to-Restock
* **Posnic Reference:** `items_write.html` (`items_barcodes_alt`, `Same as SKU`, GTIN validation), `item.model.js` (`selling_units`, `stock_locations`), `utils/item-barcodes.js`, `utils/gtin.js`.
* **Why Adopt (Extends `OSPOS-01` / `OSPOS-02`):** Real-world Indian retail/FMCG products often arrive with updated manufacturer barcodes across batches, or are sold both as a single piece and as a 6-pack/carton (`selling_units` with conversion factor). Also, in Nexestate's `InventoryView`, scanning a barcode should jump straight to restocking or creating that product.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `product_barcodes` (`id`, `organization_id`, `business_id`, `product_id`, `barcode`, `pack_multiplier` `INT DEFAULT 1`, `is_primary` `BOOLEAN`, unique on `(business_id, barcode)`).
  * **Backend & Frontend:**
    * Update `InventoryService.scanBarcode` to resolve both `products.barcode` and `product_barcodes.barcode`, returning the `pack_multiplier` (e.g., scanning a carton barcode adds `6` units or a pack-priced variant).
    * Add **Scan-to-Restock** button in `InventoryView` (`useBarcodeScanner` + `CameraBarcodeModal`): scanning an existing product opens its **Adjust stock (`STOCK_IN`)** modal immediately; scanning an unknown barcode pre-fills the **Add product** modal (and queries `barcode_reference`).
* **Acceptance Criteria:**
  * [ ] A product can hold 1 primary barcode + N alternate/pack barcodes.
  * [ ] Scanning in `InventoryView` opens restock for known barcodes or pre-fills Add Product for unknown ones.

---

### POSNIC-06 — Guest Bill Splitting & Seat/Line Proportional Allocation
* **Posnic Reference:** `services/guest-bill.service.js`, `utils/guest-bill-split.js`.
* **Why Adopt:** When café groups or lodge guests split a table bill by item or by person/seat, naive percentage splitting causes 1–2 paisa rounding mismatches across taxes, discounts, and service charges. Posnic's minor-unit largest-remainder allocation (`allocate(amountMinor, weights)`) guarantees that `sum(split_bills) === original_bill_total` down to the exact paisa.
* **Proposed Nexestate Implementation:**
  * Pure TypeScript utility (`bill-split.util.ts`) using integer paise + deterministic largest-remainder allocation across line items, discounts, and GST.
  * UI workflow on parked/table orders: select items/quantities or N equal shares → generate split payable sub-bills → settle each independently (e.g., Guest A pays UPI, Guest B pays Cash).
* **Acceptance Criteria:**
  * [ ] Sum of all split bill subtotals, taxes, discounts, and totals equals the parent order to 0 paise discrepancy.

---

### POSNIC-07 — QR Table / Lodge Room-Service Storefront & Folio Charge Link
* **Posnic Reference:** `routes/online-ordering.routes.js`, `order/`, `menu/`, `services/room-charge.js`.
* **Alignment with Nexestate Roadmap:** Bridges **Phase 4 (Lodge/Guesthouse)** and **Phase 6A (Cafe)**.
* **Why Adopt:** Posnic unifies QR table menus and kiosk terminals behind a public storefront route (`/order/:storeSlug`) using `show_on_menu` items. In Nexestate, this enables two high-value workflows:
  1. **Café Table QR Menu / Self-Order** (read-only digital menu first, optional guest ordering into pending approval queue).
  2. **Lodge Room-Service Ordering ("Charge to Room Folio"):** A lodge guest scans a room QR code (or staff selects an occupied Lodge room/stay at the Cafe POS) and posts the cafe bill to the guest's active Lodge folio rather than taking immediate cash/UPI.
* **Proposed Nexestate Implementation:**
  * Public read-only menu endpoint (`GET /api/v1/public/menu/:businessSlug`) exposing only `show_on_menu = true` items with `diet`, prices, and active dayparts.
  * Optional `CHARGE_TO_FOLIO` settlement path (once Phase 4 Lodge folios exist) linking a `sales_orders` record to `lodge_stays.id` without double-counting revenue in Finance.
* **Acceptance Criteria:**
  * [ ] Read-only public menu page renders cleanly on mobile from a printable QR code.
  * [ ] Room-folio link (Phase 4 dependency) records cafe charges onto the guest folio and reconciles cleanly once the folio is settled.

---

### POSNIC-08 — Paid-Bill / Payment Correction & Partial Item Return Workflows
* **Posnic Reference:** `services/paid-bill-edit.js`, `services/payment-correction.js`, `sale.model.js` (`items_return[]`).
* **Why Adopt:** Right now Nexestate supports full order **voiding** (`POST /api/v1/pos/order/:id/void`), which reverses the entire order. In daily retail/café operations, cashiers frequently need two lighter corrections:
  1. **Payment Method Correction:** Cashier accidentally selected `CASH` instead of `UPI` on checkout. Fix via an auditable correction/reversal entry in `finance_transactions` rather than voiding stock and re-ringing 15 items.
  2. **Partial Item Return:** Customer returns 1 of 3 purchased items; restock only that 1 item (`STOCK_IN`), issue a partial refund transaction, and preserve the original invoice history.
* **Proposed Nexestate Implementation:**
  * `POST /api/v1/pos/order/:id/correct-payment` (updates payment allocation via paired Finance reversal + reposting, keeping order & stock untouched, with audit reason).
  * `POST /api/v1/pos/order/:id/return-items` (`sales_order_returns` + `sales_order_return_items`, partial stock restoration, prorated GST reversal, and Finance refund entry).
* **Acceptance Criteria:**
  * [ ] Payment-method correction updates Finance accounts via reversal/repost without altering inventory.
  * [ ] Partial return restores only returned quantities, cannot exceed original purchased quantity across repeated returns, and reconciles net revenue + GST.

---

### POSNIC-09 — GSTR-1 B2B JSON Export & Per-Head ITC Netting (`IGST→CGST→SGST`)
* **Posnic Reference:** `docs/INDIA_GST_RETURNS_GAPS.md`, `api/src/utils/tax-netting.js`, `gstOneReportPageJson` in `sale.repository.js`.
* **Why Adopt (Extends `OSPOS-09`):** Posnic's own GST gap audit (`INDIA_GST_RETURNS_GAPS.md`) highlights **two genuinely accurate components** worth adopting while discarding the rest:
  1. **GSTR-1 B2B JSON export schema** grouped by `{ order_id, customer_gstin (ctin), rate }` with place-of-supply state code derived from GSTIN's first 2 digits (`pos`), ready for the Indian GST offline tool.
  2. **Per-head statutory ITC netting (`tax-netting.js`):** Treating `IGST`, `CGST`, and `SGST` as separate ledgers and netting input credit in statutory order (**IGST credit offsets IGST → CGST → SGST; CGST credit never offsets SGST; SGST credit never offsets CGST**).
* **Proposed Nexestate Implementation:**
  * `gst-netting.util.ts` in `apps/api/src/finance/` for monthly GST liability summaries.
  * `GET /api/v1/pos/:businessId/gst/gstr1-b2b.json` (once B2B customer GSTINs from `OSPOS-06` and CGST/SGST/IGST split from `OSPOS-09` are in place).
* **Acceptance Criteria:**
  * [ ] Unit tests verify statutory IGST/CGST/SGST cross-utilization rules (CGST never pays SGST).
  * [ ] B2B JSON export groups invoice items cleanly by `(invoice, ctin, rate)` using paise-accurate values.

---

### POSNIC-10 — Financial Invariant Checker (`money-invariants` Audit Suite)
* **Posnic Reference:** `api/src/utils/money-invariants.js`, `api/scripts/audit-money.js`.
* **Alignment with Nexestate Roadmap:** Reinforces **Roadmap §6 ("Correct money and time handling")** and **§7 ("Minimum release gate")**.
* **Why Adopt:** Unit tests check synthetic cases you thought of; an invariant checker can run both in Vitest e2e tests **and** as an on-demand CLI/admin script over real PostgreSQL data to prove that:
  * Every `sales_order`'s `subtotal_paise`, `tax_paise`, `discount_paise`, and `total_paise` reconcile with its `sales_order_items` and `sales_order_payments`.
  * Every completed non-voided order has matching reconciled `finance_transactions` (no missing or duplicate postings).
  * Every product's `current_stock` equals the sum of its `inventory_transactions` ledger.
* **Proposed Nexestate Implementation:**
  * `apps/api/src/common/money-invariants.util.ts` + CLI script `pnpm audit:invariants` (read-only tenant-scoped diagnostic report).
* **Acceptance Criteria:**
  * [ ] Returns structured per-record violation diagnostics (`rule`, `recordId`, `expectedPaise`, `actualPaise`) and exits non-zero in CI/audit scripts if any invariant fails.

---

### POSNIC-11 — Universal Command Palette (`Cmd/Ctrl+K`)
* **Posnic Reference:** `docs/UNIVERSAL_SEARCH.md`, `api/src/routes/search.routes.js`.
* **Why Adopt:** Nexestate spans multiple domains (Properties, Buildings, Spaces, Tenants, Leases, Rent, Finance, Businesses, POS, Inventory, Settings). A keyboard-first `Cmd/Ctrl+K` command palette lets the owner jump straight to any page, entity record (e.g., tenant phone, space code `G-101`, invoice `INV-...`, product barcode/SKU), or quick-create dialog (`New Sale`, `Add Expense`, `Record Rent Payment`).
* **Proposed Nexestate Implementation:**
  * Global `CommandPalette` modal in `apps/property-web` (`Cmd/Ctrl+K`) combining static navigation/actions + debounced `GET /api/v1/search?q=...` scoped to `organization_id`.
  * Selecting a create action opens the target form/modal without ever auto-submitting mutations.
* **Acceptance Criteria:**
  * [ ] `Cmd/Ctrl+K` navigates across properties, spaces, tenants, businesses, products, and orders.
  * [ ] Strictly respects `organization_id` isolation and opens forms safely without side effects.

---

### POSNIC-12 — ESC/POS Thermal Receipt & KOT Bridge (58mm / 80mm + Cash Drawer)
* **Posnic Reference:** `src/escpos-receipt.js`, `src/escpos-kot.js`, `src/escpos-unicode.js`, `src/print-ledger.js`, `docs/HARDWARE_MATRIX.md`.
* **Why Adopt:** Browser `@media print` works well for A4 and basic thermal printing via OS print dialogs, but high-volume counters eventually want one-click silent 58mm/80mm ESC/POS receipts + RJ11 cash-drawer kick without dialog popups.
* **Proposed Nexestate Implementation:**
  * Keep Nexestate web-first (never adopt Electron!). Provide an optional, standalone **WebUSB / WebSerial** or lightweight local print-bridge helper (with idempotent print-job deduplication) triggered from `PrintableReceiptModal` / KDS when a shop configures a thermal printer.
* **Acceptance Criteria:**
  * [ ] Clean fallback to browser `@media print` when no direct ESC/POS printer is paired.
  * [ ] Supports 32-col (58mm) and 48-col (80mm) column layouts with optional cash-drawer pulse command.

---

## 5. Anti-Patterns from Posnic to Explicitly Avoid

When implementing any feature above in Nexestate, **do not** carry over these Posnic patterns:

1. **AGPL-3.0 / SSPL Licensing Contamination:** Never copy Posnic source code, bundled fonts/assets without license checks, or MongoDB/Electron packaging scripts into Nexestate.
2. **Electron + Bundled Database Desktop Architecture:** Nexestate is a cloud/container web platform (Next.js + NestJS + PostgreSQL/Supabase). Do not introduce local-first MongoDB instances, port-hashing hacks, or sync agents.
3. **Legacy PHP-Port Dual Routes & Inconsistent Casing:** Posnic maintains duplicate route aliases (`/settings` + `/setting`), mixed `snake_case`/`camelCase` schemas, and 2,000+ line models (`sale.model.js`) where controllers bypass services. Keep Nexestate's strict TypeScript DTOs, controller → service boundaries, and consistent SQL snake_case / JSON camelCase mapping.
4. **Posnic's Incomplete GSTR-2 / 2B / 3B / 9 Screens:** Per Posnic's own `INDIA_GST_RETURNS_GAPS.md`, several of its GST report tabs rely on broken groupings or static empty headings. Only adopt verified tax math and statutory netting rules.
5. **Unrequested AI Assistants / Browser-Scraped WhatsApp (`whatsapp-web.js`):** Nexestate's [`roadmap.md`](../roadmap.md) explicitly keeps AI assistants out of scope for core operations; use official, auditable notification channels in Phase 7 instead of fragile browser-automation WhatsApp clients.
