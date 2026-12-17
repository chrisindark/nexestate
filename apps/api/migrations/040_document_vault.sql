-- ============================================================================
-- Migration: 040_document_vault.sql
-- Phase 4 / Slice 4A (P2.4): Private Document Vault (Tenant KYC, Signed Leases,
-- Lodge Guest IDs / Form-C, Expense Receipts, Vendor Bills & Support Screenshots)
--
-- Security & Quotas:
--   - Every object path is prefixed with {organization_id}/{document_id}/...
--     inside private Supabase Storage bucket `org-vault`.
--   - Tenant isolation via RLS using public.current_organization_id().
--   - Platform-admin read policy is strictly scoped to `support_ticket` rows
--     so admins can inspect ticket screenshots without exposing tenant KYC/IDs.
--   - Quota enforcement (`storageMb`) counts active + recent pending_upload
--     bytes per organization via QuotasService.
--
-- Rollback (if ever needed):
--   DROP TABLE IF EXISTS public.documents;
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.documents (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    entity_type VARCHAR(32) NOT NULL
        CHECK (entity_type IN (
            'tenant_kyc',
            'lease',
            'lodge_guest_id',
            'expense_receipt',
            'vendor_bill',
            'support_ticket',
            'general'
        )),
    entity_id VARCHAR(64),
    category VARCHAR(32) NOT NULL DEFAULT 'other'
        CHECK (category IN (
            'aadhaar_kyc',
            'pan_kyc',
            'signed_agreement',
            'passport_visa',
            'form_c_id',
            'bill_receipt',
            'screenshot',
            'other'
        )),
    title VARCHAR(200) NOT NULL,
    file_name VARCHAR(255) NOT NULL,
    mime_type VARCHAR(120) NOT NULL,
    byte_size BIGINT NOT NULL CHECK (byte_size > 0),
    sha256 VARCHAR(64),
    bucket_name VARCHAR(64) NOT NULL DEFAULT 'org-vault',
    object_path VARCHAR(512) NOT NULL UNIQUE,
    status VARCHAR(24) NOT NULL DEFAULT 'pending_upload'
        CHECK (status IN ('pending_upload', 'active', 'deleted')),
    uploaded_by VARCHAR(255) NOT NULL,
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX IF NOT EXISTS idx_documents_org_entity
    ON public.documents (organization_id, status, entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_documents_org_quota
    ON public.documents (organization_id, status) INCLUDE (byte_size);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.documents TO nexestate_app;

ALTER TABLE public.documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_documents ON public.documents;
CREATE POLICY tenant_isolation_documents ON public.documents
    FOR ALL
    TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_documents_support_select ON public.documents;
CREATE POLICY platform_admin_documents_support_select ON public.documents
    FOR SELECT
    TO nexestate_app
    USING (public.is_platform_admin() AND entity_type = 'support_ticket');
