-- ============================================================================
-- Migration: 043_fix_sales_order_items_fk_cascade.sql
-- Fix foreign key constraint on sales_order_items.product_id to allow
-- cascading deletes when products are removed during workspace purge.
-- Since product_id is nullable (migration 008), we use ON DELETE SET NULL
-- to preserve sales order history while allowing product deletion.
-- ============================================================================

-- Drop the existing foreign key constraint (auto-generated name)
ALTER TABLE public.sales_order_items
    DROP CONSTRAINT IF EXISTS sales_order_items_product_id_fkey;

-- Re-add the foreign key with ON DELETE SET NULL
ALTER TABLE public.sales_order_items
    ADD CONSTRAINT sales_order_items_product_id_fkey
    FOREIGN KEY (product_id) REFERENCES public.products(id) ON DELETE SET NULL;

-- Grant permissions to nexestate_app
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_order_items TO nexestate_app;