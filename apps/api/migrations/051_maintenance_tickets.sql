-- ============================================================================
-- Migration: 051_maintenance_tickets.sql
-- P3.1: Maintenance & housekeeping tickets linked to property/space/room/bed/
--       business, with idempotent expense posting to finance_transactions.
-- ============================================================================

-- 1. Extend finance_transactions source_type constraint & unique index
ALTER TABLE public.finance_transactions
    DROP CONSTRAINT IF EXISTS finance_transactions_source_type_check;

ALTER TABLE public.finance_transactions
    ADD CONSTRAINT finance_transactions_source_type_check CHECK (
        source_type IN (
            'manual',
            'rent_payment',
            'pos_sale',
            'pos_payment',
            'pos_customer_payment',
            'pos_refund',
            'shop_expense',
            'vendor_payment',
            'lodge_payment',
            'dorm_payment',
            'maintenance_ticket',
            'correction',
            'refund'
        )
    );

DROP INDEX IF EXISTS public.uq_finance_source_posted;
CREATE UNIQUE INDEX IF NOT EXISTS uq_finance_source_posted
    ON public.finance_transactions (organization_id, source_type, source_id)
    WHERE source_id IS NOT NULL
      AND source_type IN (
          'rent_payment',
          'pos_sale',
          'pos_payment',
          'pos_customer_payment',
          'pos_refund',
          'shop_expense',
          'vendor_payment',
          'lodge_payment',
          'dorm_payment',
          'maintenance_ticket'
      )
      AND status = 'posted';

-- 2. Maintenance & housekeeping tickets
CREATE TABLE IF NOT EXISTS public.maintenance_tickets (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    ticket_number VARCHAR(64) NOT NULL,
    title VARCHAR(200) NOT NULL,
    description TEXT,
    category VARCHAR(32) NOT NULL DEFAULT 'general'
        CHECK (category IN (
            'plumbing',
            'electrical',
            'hvac',
            'carpentry',
            'cleaning',
            'appliance',
            'security',
            'painting',
            'pest_control',
            'general'
        )),
    priority VARCHAR(16) NOT NULL DEFAULT 'medium'
        CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
    status VARCHAR(24) NOT NULL DEFAULT 'open'
        CHECK (status IN ('open', 'assigned', 'in_progress', 'resolved', 'closed', 'cancelled')),
    property_id VARCHAR(36)
        REFERENCES public.properties(id) ON DELETE SET NULL,
    space_id VARCHAR(36)
        REFERENCES public.spaces(id) ON DELETE SET NULL,
    lodge_room_id VARCHAR(36)
        REFERENCES public.lodge_rooms(id) ON DELETE SET NULL,
    dorm_bed_id VARCHAR(36)
        REFERENCES public.dorm_beds(id) ON DELETE SET NULL,
    business_id VARCHAR(36)
        REFERENCES public.businesses(id) ON DELETE SET NULL,
    reported_by_type VARCHAR(24) NOT NULL DEFAULT 'staff'
        CHECK (reported_by_type IN ('staff', 'tenant', 'lodge_guest', 'dorm_resident')),
    reported_by_id VARCHAR(36),
    reported_by_name VARCHAR(255),
    vendor_name VARCHAR(255),
    vendor_phone VARCHAR(32),
    estimated_cost_paise BIGINT NOT NULL DEFAULT 0
        CHECK (estimated_cost_paise >= 0),
    actual_cost_paise BIGINT NOT NULL DEFAULT 0
        CHECK (actual_cost_paise >= 0),
    finance_transaction_id VARCHAR(36)
        REFERENCES public.finance_transactions(id) ON DELETE SET NULL,
    expense_posted_at TIMESTAMP WITH TIME ZONE,
    mark_clean_on_resolve BOOLEAN NOT NULL DEFAULT FALSE,
    resolution_notes TEXT,
    assigned_at TIMESTAMP WITH TIME ZONE,
    started_at TIMESTAMP WITH TIME ZONE,
    resolved_at TIMESTAMP WITH TIME ZONE,
    closed_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_maintenance_ticket_number UNIQUE (organization_id, ticket_number)
);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_org_status
    ON public.maintenance_tickets (organization_id, status, priority, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_org_property
    ON public.maintenance_tickets (organization_id, property_id)
    WHERE property_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_maintenance_tickets_org_reporter
    ON public.maintenance_tickets (organization_id, reported_by_type, reported_by_id)
    WHERE reported_by_id IS NOT NULL;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.maintenance_tickets TO nexestate_app;
ALTER TABLE public.maintenance_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_maintenance_tickets ON public.maintenance_tickets;
CREATE POLICY tenant_isolation_maintenance_tickets ON public.maintenance_tickets
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

DROP POLICY IF EXISTS platform_admin_maintenance_tickets_select ON public.maintenance_tickets;
CREATE POLICY platform_admin_maintenance_tickets_select ON public.maintenance_tickets
    FOR SELECT TO nexestate_app
    USING (public.is_platform_admin());
