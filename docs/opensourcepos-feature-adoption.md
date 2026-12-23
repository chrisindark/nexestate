# OpenSourcePOS Feature Adoption & Development Tracker

> **Status:** Active Backlog (Reference repository reviewed and removed)
> **Source Evaluated:** `opensourcepos` (`3.4.3` / `3.4.4-dev`, CodeIgniter 4 + MySQL)
> **Target System:** Nexestate (`apps/api` NestJS v12 + `apps/property-web` Next.js 16 + PostgreSQL/Supabase)
> **Last Updated:** 29 November 2026

---

## 1. Purpose & Licensing Note

`opensourcepos` was cloned temporarily into the workspace to audit mature retail/restaurant POS workflows, compare them against Nexestate's existing modules, and document features worth adapting into Nexestate's roadmap.

* **Why a clean adoption plan instead of direct code reuse:** OSPOS is PHP/CodeIgniter 4/MySQL/jQuery, whereas Nexestate is TypeScript/NestJS/Next.js/PostgreSQL with strict multi-tenant RLS (`organization_id`), integer paise arithmetic, and immutable financial reversal rules.
* **Licensing reminder:** OSPOS is MIT-licensed with a footer attribution requirement if redistributing OSPOS itself. All features listed below are to be designed and implemented natively in Nexestate's architecture—no OSPOS source files should be copied verbatim.

---

## 2. Already Implemented in Nexestate (Do Not Re-Build)

Before pulling features from OSPOS, note that Nexestate **already implements** several core capabilities as of migrations `001`–`010`:

| Capability | Existing Nexestate Implementation |
| :--- | :--- |
| **Product Catalog, MRP, GST %, HSN/SAC** | `apps/api/migrations/009_pos_mrp_gst_and_barcode_reference.sql`, `apps/api/src/inventory/` (`cost_price_paise`, `mrp_paise`, `selling_price_paise`, `gst_rate_bps`, `tax_inclusive`, `hsn_sac_code`, `brand`, `pack_size`) |
| **Inventory Stock-Up & Audit Ledger** | `InventoryView.tsx` + `InventoryService` (`createProduct`, `updateProduct`, `adjustStock` with `STOCK_IN` / `STOCK_OUT` / `DAMAGE` / `ADJUSTMENT`, `low_stock_threshold`) |
| **CSV Bulk Product Import & Cross-Business Copy** | `InventoryController` (`import-template.csv`, `products/bulk-import`, `products/copy`) + `barcode_reference` lookup table |
| **HID + Camera Barcode Scanning** | `useBarcodeScanner.ts` (keyboard-wedge scanner), `CameraBarcodeModal.tsx` (camera scanning), `InventoryController` (`:businessId/scan/:barcode`) |
| **Saved OTC / Non-Barcoded Quick Items & Custom Lines** | `008_pos_otc_and_ledger.sql`, `010_pos_otc_items.sql`, `PosController` (`otc-items` CRUD + `custom_otc` checkout items) |
| **POS Checkout, Voiding & Printable Receipt** | `PosView.tsx`, `PosOrdersView.tsx`, `PrintableReceiptModal.tsx`, `PosService` (atomic stock deduction, order void with stock restoration & Finance reversal) |
| **Finance Accounts, Categories, Ledger & Reconciliation** | `007_finance.sql`, `FinanceService` (accounts, categories, transfers, refunds, reversals, source reconciliation preventing double-counting) |
| **Daily Cash/UPI Summary** | `ExpensesService.getDayEndReconciliation` (opening cash + cash/UPI sales − cash/UPI expenses) |

---

## 3. Progress Tracker

| ID | Feature | Priority | Target Area | Status |
| :--- | :--- | :---: | :--- | :---: |
| **OSPOS-01** | Batch Stock Receivings & Supplier Directory | **P0** | Inventory / Finance | `[x] Done` |
| **OSPOS-02** | Barcode Sticker / Label Sheet Generation & Printing | **P0** | Inventory / Web UI | `[x] Done` |
| **OSPOS-03** | Parked / Suspended Orders & Cafe Table Slots | **P1** | POS / Cafe | `[x] Done` |
| **OSPOS-04** | Split Payments, UTR/Terminal Ref & Cash Rounding | **P1** | POS / Finance | `[x] Done` |
| **OSPOS-05** | Stateful Shift Cashup (Open/Close Register) | **P1** | POS / Finance | `[x] Done` |
| **OSPOS-06** | Customer Directory, Store Credit & B2B Tax ID | **P1** | POS / Customers | `[x] Done` |
| **OSPOS-07** | Item Kits / Combos & Recipe/BOM Stock Deduction | **P2** | Inventory / Cafe | `[x] Done` |
| **OSPOS-08** | Inter-Business / Inter-Space Stock Transfers | **P2** | Inventory | `[x] Done` |
| **OSPOS-09** | GST Split (CGST/SGST/IGST) & Formal A4 Tax Invoice / Quotes | **P2** | POS / Invoicing | `[x] Done` |
| **OSPOS-10** | Weighted / Price-Embedded Barcode Parsing | **P2** | Inventory / POS | `[x] Done` |
| **OSPOS-11** | Configurable POS Hotkeys & Bill Sequence Tokens | **P3** | POS UX / Settings | `[x] Done` |
| **OSPOS-12** | Staff Scoped Permissions & Cost/Margin Visibility Toggle | **P3** | Auth / RBAC | `[x] Done` |

---

## 4. Detailed Feature Specifications (Cherry-Picked from OSPOS)

### OSPOS-01 — Batch Stock Receivings & Supplier Directory
* **OSPOS Reference:** `Receivings` controller, `Suppliers` (`GOODS_SUPPLIER` vs `COST_SUPPLIER`), `ospos_receivings`, `ospos_receivings_items`, `receiving_quantity` pack-to-unit conversion.
* **Gap in Nexestate:** Restocking currently requires adjusting one product at a time (`adjustStock`) and `shop_expenses` stores only a free-text `payee` string.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `suppliers` (`id`, `organization_id`, `name`, `supplier_type` `goods|service`, `phone`, `email`, `gstin`, `address`, `notes`, `is_active`).
    * `stock_receivings` (`id`, `organization_id`, `business_id`, `supplier_id`, `reference_number`, `received_date`, `payment_method`, `total_paise`, `finance_transaction_id`, `notes`, `created_by`, `created_at`).
    * `stock_receiving_items` (`id`, `receiving_id`, `product_id`, `quantity_packs`, `pack_multiplier`, `base_units_added`, `unit_cost_paise`, `line_total_paise`).
  * **Backend (`apps/api`):** Transactional receiving endpoint that locks products, increments `current_stock`, writes `STOCK_IN` `inventory_transactions` linked via `reference_id`, optionally updates `cost_price_paise` / `selling_price_paise`, and optionally posts a reconciled `Supplies & Inventory` expense to `finance_transactions`.
  * **Frontend (`apps/property-web`):** "Receive Stock" workspace using `useBarcodeScanner` + `CameraBarcodeModal` so staff can scan a whole supplier delivery carton-by-carton, enter pack qty & cost, and submit in one batch.
* **Acceptance Criteria:**
  * [ ] Suppliers CRUD with optional GSTIN and type (`goods` / `service`).
  * [ ] Barcode scan adds/increments items in a draft receiving cart.
  * [ ] Submitting a receiving atomically updates stock, inventory ledger, and optional Finance expense without double-counting.

---

### OSPOS-02 — Barcode Sticker / Label Sheet Generation & Printing
* **OSPOS Reference:** `Barcode_lib` (`picqer/php-barcode-generator`), `barcodes/barcode_sheet.php`, `configs/barcode_config.php`.
* **Gap in Nexestate:** Nexestate can scan barcodes and look up `barcode_reference`, but cannot generate or print barcode labels for unlabelled goods (loose snacks, homemade cafe packs, local items).
* **Proposed Nexestate Implementation:**
  * **Auto-Barcode Helper:** Deterministic/unique internal barcode generator (e.g., EAN-13 with internal prefix `200...` + check digit, or Code 128 SKU code) when creating a product without a manufacturer barcode.
  * **Frontend Print Sheet (`apps/property-web`):** Label sheet modal/route using a lightweight client SVG barcode renderer (`jsbarcode` or `bwip-js`) with configurable label fields (shop name, product name, MRP/selling price in ₹, SKU/barcode) and print grid presets (e.g., A4 3×8 / 4×10 sticker sheets or thermal 50×25mm single labels).
* **Acceptance Criteria:**
  * [x] Generate valid internal barcode on demand for products missing one.
  * [x] Select one or multiple products + copy counts and print clean SVG barcode stickers via `@media print`.
  * [x] Printed stickers scan cleanly back into `PosView` via both HID scanner and `CameraBarcodeModal`.

---

### OSPOS-03 — Parked / Suspended Orders & Cafe Table Slots
* **OSPOS Reference:** `ospos_sales_suspended*`, `Dinner_table` (`Delivery`, `Take Away`, numbered tables with occupied `status`).
* **Gap in Nexestate:** `PosView` stores a single active `cart` in React state; refreshing the browser or serving a second walk-in customer while someone else is still ordering loses/blocks the current cart.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `pos_service_slots` (or `dining_tables`) per business (`id`, `organization_id`, `business_id`, `name` e.g. `Counter`, `Take Away`, `Table 1`, `slot_type`, `status` `available|occupied`, `sort_order`, `is_active`).
    * Extend `sales_orders.status` (or add `pos_draft_orders`) to support `'open' | 'parked'` drafts with persisted line items, slot assignment, and `updated_at`—without deducting inventory or posting to Finance until checkout completes.
  * **Frontend (`apps/property-web`):** "Hold / Park Order" button, "Open Orders" drawer/badge showing parked bills & occupied tables, and one-click resume/merge/discard.
* **Acceptance Criteria:**
  * [ ] Cashier can park an in-progress order (optionally linked to a table/takeaway slot) and start a new bill immediately.
  * [ ] Parked orders do **not** deduct `current_stock` or create `finance_transactions`.
  * [ ] Resuming and checking out a parked order validates live stock, completes the sale, and frees the assigned slot.

---

### OSPOS-04 — Split Payments, UTR/Terminal Ref & Cash Rounding
* **OSPOS Reference:** `ospos_sales_payments` composite payments, `locale_helper.php` (`referenceCodePaymentTypes`), `Rounding_mode.php` + `cash_adjustment`.
* **Gap in Nexestate:** `CheckoutDto` currently supports only one `paymentMethod` per order, has no payment reference/UTR field on `sales_orders`, and has no explicit cash-rounding line.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `sales_order_payments` (`id`, `sales_order_id`, `organization_id`, `payment_method`, `amount_paise`, `reference_code`, `cash_tendered_paise`, `change_returned_paise`, `is_cash_adjustment`).
    * Keep summary fields or derive order payment breakdown cleanly for Finance reconciliation (e.g., ₹200 Cash + ₹150 UPI posts accurately to Cash Drawer and UPI Business Account!).
  * **Cash Rounding:** Optional rounding mode (e.g., nearest ₹1 / ₹5 for cash tenders) recorded as an explicit rounding adjustment so `subtotal + tax - discount + rounding === sum(payments)`.
* **Acceptance Criteria:**
  * [ ] Checkout modal allows splitting a bill across 2+ methods (e.g., Cash + UPI, or Card + UPI).
  * [ ] Optional UTR / card authorization reference captured for non-cash tenders and shown on receipts/orders.
  * [ ] Split payments reconcile accurately to separate `finance_accounts` without rounding drift.

---

### OSPOS-05 — Stateful Shift Cashup (Open / Close Register)
* **OSPOS Reference:** `Cashups` controller, `ospos_cash_up` (`open_date`, `close_date`, `open_amount_cash`, `transfer_amount_cash`, `closed_amount_*`, `open_employee_id`, `close_employee_id`, `note`).
* **Gap in Nexestate:** `ExpensesService.getDayEndReconciliation` computes a dynamic summary for a calendar date with an ad-hoc `openingCashPaise` parameter, rather than persisting shift open/close records.
* **Proposed Nexestate Implementation:**
  * **DB Migration:** `pos_cashups` (`id`, `organization_id`, `business_id`, `status` `open|closed`, `opened_at`, `closed_at`, `opened_by`, `closed_by`, `opening_cash_paise`, `cash_drops_paise`, `expected_cash_paise`, `expected_upi_paise`, `expected_card_paise`, `counted_cash_paise`, `discrepancy_paise`, `notes`).
  * **Backend:** Opening a shift captures float; closing a shift aggregates completed `sales_orders` and `shop_expenses` strictly within `[opened_at, closed_at]`, calculates expected drawer cash (`opening + cash_sales - cash_expenses - cash_drops`), and records counted cash + variance.
* **Acceptance Criteria:**
  * [ ] Owner/cashier can open a shift with starting float and record mid-shift cash drops/transfers.
  * [ ] Closing a shift locks expected totals for the exact shift window and stores any over/short discrepancy with notes.

---

### OSPOS-06 — Customer Directory, Store Credit & B2B Tax ID
* **OSPOS Reference:** `Customers` (`ospos_people` + `ospos_customers`), `tax_id`, `discount_percent`, `due` payments, `Giftcards` / `Customer_rewards`.
* **Gap in Nexestate:** `CheckoutDto` accepts `paymentMethod: 'CREDIT'`, yet `sales_orders` has no `customer_id`, so credit sales cannot be attributed to a person or settled later, and B2B invoices cannot include customer tax ID/address.
* **Proposed Nexestate Implementation:**
  * **DB Migration:**
    * `pos_customers` (`id`, `organization_id`, `business_id` nullable for org-wide sharing, `name`, `phone`, `email`, `gstin`, `address`, `default_discount_bps`, `credit_limit_paise`, `is_active`).
    * Add `customer_id` to `sales_orders` + `customer_credit_payments` (or link settlements to `finance_transactions`) to track unpaid credit balances and partial settlements.
  * **Phase Later:** Optional loyalty points or prepaid store credit / gift cards once core credit ledger is battle-tested.
* **Acceptance Criteria:**
  * [ ] Quick-search/create customer inside `PosView` (phone/name lookup).
  * [ ] Selecting `CREDIT` payment requires a `customer_id` and updates the customer's outstanding balance.
  * [ ] Customer GSTIN and billing info appear on receipts/tax invoices when present.

---

### OSPOS-07 — Item Kits / Combos & Recipe/BOM Stock Deduction
* **OSPOS Reference:** `Item_kits`, `ospos_item_kit_items` (`PRICE_ALL`, `PRICE_KIT`, `PRICE_KIT_ITEMS`, `PRINT_ALL`, `PRINT_KIT`).
* **Alignment with Nexestate Roadmap:** Directly implements **Phase 6B (Cafe Recipe/BOM mapping & combo deals)** in `roadmap.md`.
* **Proposed Nexestate Implementation:**
  * **DB Migration:** `product_bundles` / `product_bom_items` (`parent_product_id`, `component_product_id`, `component_quantity`, `pricing_mode`, `print_components`).
  * **Backend:** Selling a combo or menu item (e.g., *Cold Coffee* deducting milk/coffee/cup stock, or *Snack Combo* deducting chips + soda) validates component stock and atomically deducts each component in `inventory_transactions`.
* **Acceptance Criteria:**
  * [ ] Define combo/recipe components for any product or cafe menu item.
  * [ ] Checkout checks component availability and logs component deductions on sale (and restores them on order void).

---

### OSPOS-08 — Inter-Business / Inter-Space Stock Transfers
* **OSPOS Reference:** `Receivings` requisition mode (`stock_source` → `stock_destination` with location permission checks).
* **Gap in Nexestate:** `InventoryService.copyProducts` duplicates product *definitions* across businesses, but doesn't transfer physical *stock quantities* from a storehouse/godown to a retail/cafe counter.
* **Proposed Nexestate Implementation:**
  * Atomic `transferStock` endpoint moving `quantity` of matching SKU/barcode products from `sourceBusinessId` to `targetBusinessId` (or creating the target product record if missing), writing paired `STOCK_OUT` and `STOCK_IN` `inventory_transactions` with a shared transfer reference ID.
* **Acceptance Criteria:**
  * [ ] Transferring stock never creates or destroys total org inventory (`source - qty` and `target + qty` in one DB transaction).
  * [ ] Fails cleanly if source stock is insufficient.

---

### OSPOS-09 — GST Split (CGST / SGST / IGST) & Formal A4 Tax Invoice / Quotes
* **OSPOS Reference:** `Tax_lib.php`, `3.3.0_indiagst.sql` (`tax_jurisdictions`, `tax_rates`, `sales_taxes`), `invoice.php`, `tax_invoice.php`, `quote.php`, `dompdf`.
* **Gap in Nexestate:** Migration `009` already stores `gst_rate_bps`, `tax_inclusive`, `hsn_sac_code`, and `sales_order_items.tax_paise`, while `PrintableReceiptModal` only renders a compact thermal-style receipt showing a single `Tax / GST` line.
* **Proposed Nexestate Implementation:**
  * Compute and snapshot **CGST + SGST** (intra-state, 50/50 split) vs. **IGST** (inter-state) per HSN/tax rate slab at checkout.
  * Add an A4 GST **Tax Invoice** print/PDF layout (seller GSTIN, buyer GSTIN, HSN summary table, CGST/SGST/IGST columns, amount in words) alongside the existing 80mm thermal receipt, plus optional **Estimate / Quote** mode (`sales_order_status = 'quote'`) convertible to a paid order.
* **Acceptance Criteria:**
  * [x] Receipt/Tax Invoice prints an HSN-wise GST slab summary (`Taxable Value`, `CGST`, `SGST`, `IGST`).
  * [x] Supports both 80mm thermal receipt and A4 Tax Invoice print views.
  * **Implemented (B2C scope):** migration `017` adds supplier GSTIN/address/state, a sequential per-business invoice number per financial year, and an A4 tax-invoice print view. Intra-state B2C supplies always split CGST + SGST (IGST column stays zero). B2B buyer GSTIN capture, GSTR-1 export and quote mode remain open.

---

### OSPOS-10 — Weighted / Price-Embedded Barcode Parsing
* **OSPOS Reference:** `Token_lib::parse_barcode()`, `Token_barcode_weight.php`, `Token_barcode_price.php`.
* **Use Case:** Grocery/produce/bakery counters using barcode-printing weighing scales (e.g., EAN-13 `21IIIIWWWWWC` encoding item code + grams or price).
* **Proposed Nexestate Implementation:**
  * Configurable per-business barcode prefix/format rules in `useBarcodeScanner` / `InventoryService.scanBarcode` to extract `(itemCode, weightKg | overridePricePaise)` before adding to the POS cart.
* **Acceptance Criteria:**
  * [ ] Scanning a scale-printed barcode automatically populates the item and fractional/weighted quantity or price.

---

### OSPOS-11 — Configurable POS Hotkeys & Bill Sequence Tokens
* **OSPOS Reference:** `20260506000000_AddShortcutKeys.php`, `register.php` keyboard listener, `Token_lib` (`{ISEQ}`, `{YSEQ}`, date format tokens).
* **Gap in Nexestate:** `PosService.orderNumberFor` currently generates timestamp+random `INV-YYYYMMDD-XXXXXXRRR`, and `PosView` has no keyboard shortcuts for rapid counter billing (`F2` search, `F4` hold, `F8` checkout, `F9` clear).
* **Status:** `[x] Done` (migration `063`, `gst-invoice.util.ts`, `pos-cafe-ops` `GET/PUT /:businessId/settings/counter`, `PosView` configurable hotkeys + `?` cheat sheet modal, `PosOperationsHub` Bill Sequence & Hotkeys card; default `clearCart` bound to `F7` to avoid colliding with `F9` Instant Cash / `F10` Instant UPI).

---

### OSPOS-12 — Staff Scoped Permissions & Cost/Margin Visibility Toggle
* **OSPOS Reference:** `ospos_permissions`, `ospos_grants`, `ReportPermissions.php`, `hide_cost_profit.js`.
* **Alignment with Nexestate Roadmap:** Maps to `Phase 8` / multi-staff roles (`cafe_staff`, `lodge_staff`, `manager`, `accountant`).
* **Status:** `[x] Done` (migration `063` adds `hide_cost_profit` on `organization_members` and `pos_cashiers`; enforced server-side via `cost-visibility.util.ts` across `InventoryController` and `InventoryOpsController` for both restricted non-owner members and PIN-authenticated cashiers via `X-Pos-Cashier-Token`, with owners bypassing the member flag; toggles in `TeamAndInvitesSection` and `CashiersManageModal`).

---

## 5. Anti-Patterns from OSPOS to Explicitly Avoid

When implementing any feature above in Nexestate, **do not** carry over these OSPOS patterns:
1. **PHP Session Carts:** Do not keep multi-order/parked state only in ephemeral memory or cookies; persist open/parked bills in PostgreSQL.
2. **Soft-Delete Flags on Financial Records:** Never allow silent deletion or mutation of completed sales/payments via `deleted = 1`; preserve Nexestate's existing immutable `void` + `finance_transactions` reversal pattern.
3. **Monolithic Controllers/Services:** OSPOS's `Sales.php` (~1,975 lines) and `Reports.php` (~2,223 lines) mix formatting, auth, and SQL. Keep Nexestate's modular controller → DTO → service separation.
4. **Floating-Point Math:** Keep using integer `paise` and `bps` (basis points) on the backend—never JavaScript `Number` currency floats for stored totals.
