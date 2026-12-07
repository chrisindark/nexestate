-- ============================================================================
-- Migration: 020_barcode_reference_curated.sql
-- Purpose:
--   1. Distinguish real GTIN product barcodes from tenant-private custom codes
--      on public.products via a barcode_kind enum.
--   2. Make public.barcode_reference a shared, read-only curated catalog:
--      tenants may SELECT it, but only the migration/ops role may write.
--   3. Clear the previously-collected catalog (feature unused so far).
--
-- Write path after this migration:
--   - Ops import:  pnpm --filter api run db:import-barcodes <file>
--   - Ops sync:    pnpm --filter api run db:sync-barcodes --business-id <id>
-- ============================================================================

-- 1. Barcode kind enum (idempotent for repeated local runs)
DO $$
BEGIN
    CREATE TYPE public.barcode_kind AS ENUM ('gtin', 'custom');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END
$$;

ALTER TABLE public.products
    ADD COLUMN IF NOT EXISTS barcode_kind public.barcode_kind;

-- 2. Backfill existing barcodes: real GTINs are 8/12/13/14 digits with a valid
--    GS1 check digit; everything else is a tenant-private custom code.
CREATE OR REPLACE FUNCTION public._gtin_is_valid(code TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
IMMUTABLE
SET search_path = pg_catalog, public
AS $$
DECLARE
    len INT := length(code);
    total INT := 0;
    weight INT;
    expected INT;
BEGIN
    IF code IS NULL OR len NOT IN (8, 12, 13, 14) OR code !~ '^[0-9]+$' THEN
        RETURN FALSE;
    END IF;

    -- Payload digits run right-to-left with weights 3,1,3,1,... starting at the
    -- digit immediately left of the check digit.
    FOR i IN 1..(len - 1) LOOP
        weight := CASE WHEN i % 2 = 1 THEN 3 ELSE 1 END;
        total := total + substring(code FROM (len - i) FOR 1)::int * weight;
    END LOOP;

    expected := (10 - (total % 10)) % 10;
    RETURN expected = substring(code FROM len FOR 1)::int;
END
$$;

REVOKE ALL ON FUNCTION public._gtin_is_valid(TEXT) FROM PUBLIC;

UPDATE public.products
SET barcode_kind = CASE
        WHEN public._gtin_is_valid(barcode) THEN 'gtin'::public.barcode_kind
        ELSE 'custom'::public.barcode_kind
    END
WHERE NULLIF(BTRIM(barcode), '') IS NOT NULL
  AND barcode_kind IS NULL;

DROP FUNCTION IF EXISTS public._gtin_is_valid(TEXT);

-- 3. A barcode is either absent (both NULL) or classified. Blank strings are
--    treated as absent.
ALTER TABLE public.products
    DROP CONSTRAINT IF EXISTS chk_products_barcode_kind;
ALTER TABLE public.products
    ADD CONSTRAINT chk_products_barcode_kind
    CHECK ((NULLIF(BTRIM(barcode), '') IS NULL) = (barcode_kind IS NULL));

-- 4. barcode_reference is a shared, curated catalog. Clear prior rows (the
--    feature was unused, and provenance may include tenant custom codes).
DELETE FROM public.barcode_reference;

-- Tenants can read the shared catalog but never write it. Only the migration /
-- ops connection (table owner, RLS-bypassing) may insert or update rows.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
    ON TABLE public.barcode_reference FROM nexestate_app;
GRANT SELECT ON TABLE public.barcode_reference TO nexestate_app;

DROP POLICY IF EXISTS tenant_session_barcode_reference ON public.barcode_reference;
DROP POLICY IF EXISTS barcode_reference_read ON public.barcode_reference;
CREATE POLICY barcode_reference_read ON public.barcode_reference
    FOR SELECT
    TO nexestate_app
    USING (public.current_organization_id() IS NOT NULL);
