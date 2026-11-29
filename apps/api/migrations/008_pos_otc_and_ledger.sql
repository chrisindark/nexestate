-- ============================================================================
-- Migration: 008_pos_otc_and_ledger.sql
-- Retail & Cafe POS Enhancements:
--   1. Allow nullable product_id on sales_order_items for Over-the-Counter (OTC)
--      / non-barcoded custom line items (item_type = 'custom_otc').
--   2. Track void metadata and Finance ledger linkage on sales_orders.
-- ============================================================================

ALTER TABLE public.sales_order_items
    ALTER COLUMN product_id DROP NOT NULL;

ALTER TABLE public.sales_order_items
    ADD COLUMN IF NOT EXISTS item_type VARCHAR(32) NOT NULL DEFAULT 'inventory',
    ADD COLUMN IF NOT EXISTS barcode VARCHAR(64);

ALTER TABLE public.sales_order_items
    DROP CONSTRAINT IF EXISTS chk_sales_order_item_type;

ALTER TABLE public.sales_order_items
    ADD CONSTRAINT chk_sales_order_item_type CHECK (
        (item_type = 'inventory' AND product_id IS NOT NULL)
        OR (item_type = 'custom_otc' AND product_id IS NULL)
    );

ALTER TABLE public.sales_orders
    ADD COLUMN IF NOT EXISTS voided_at TIMESTAMP WITH TIME ZONE,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS finance_transaction_id VARCHAR(36) REFERENCES public.finance_transactions(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_sales_orders_finance_tx
    ON public.sales_orders(finance_transaction_id)
    WHERE finance_transaction_id IS NOT NULL;
