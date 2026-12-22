-- ============================================================================
-- Migration: 060_pos_service_slots_and_kot.sql
-- OSPOS-03  (P1): Cafe dining table / takeaway / room-service slots linked to
--                 held/parked orders.
-- POSNIC-03 (P1): Kitchen Order Tickets (KOT) & live KDS board with daily
--                 resetting KOT and token numbers.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.pos_service_slots (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    name VARCHAR(64) NOT NULL,
    slot_type VARCHAR(24) NOT NULL DEFAULT 'dine_in'
        CHECK (slot_type IN ('dine_in', 'takeaway', 'delivery', 'room_service')),
    capacity INT NOT NULL DEFAULT 4 CHECK (capacity >= 1),
    status VARCHAR(24) NOT NULL DEFAULT 'available'
        CHECK (status IN ('available', 'occupied')),
    sort_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT uq_pos_service_slots_name UNIQUE (organization_id, business_id, name)
);

CREATE INDEX IF NOT EXISTS idx_pos_service_slots_biz
    ON public.pos_service_slots (organization_id, business_id, is_active, sort_order);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pos_service_slots TO nexestate_app;
ALTER TABLE public.pos_service_slots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_pos_service_slots ON public.pos_service_slots;
CREATE POLICY tenant_isolation_pos_service_slots ON public.pos_service_slots
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

ALTER TABLE public.pos_held_orders
    ADD COLUMN IF NOT EXISTS slot_id VARCHAR(36)
        REFERENCES public.pos_service_slots(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS service_type VARCHAR(24) NOT NULL DEFAULT 'takeaway';

ALTER TABLE public.pos_held_orders
    DROP CONSTRAINT IF EXISTS chk_pos_held_orders_service_type;
ALTER TABLE public.pos_held_orders
    ADD CONSTRAINT chk_pos_held_orders_service_type
    CHECK (service_type IN ('dine_in', 'takeaway', 'delivery', 'room_service'));

CREATE TABLE IF NOT EXISTS public.kitchen_tickets (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    business_id VARCHAR(36) NOT NULL
        REFERENCES public.businesses(id) ON DELETE CASCADE,
    sales_order_id VARCHAR(36)
        REFERENCES public.sales_orders(id) ON DELETE SET NULL,
    held_order_id VARCHAR(36)
        REFERENCES public.pos_held_orders(id) ON DELETE SET NULL,
    slot_id VARCHAR(36)
        REFERENCES public.pos_service_slots(id) ON DELETE SET NULL,
    slot_label VARCHAR(64),
    trading_date DATE NOT NULL,
    kot_number INT NOT NULL CHECK (kot_number >= 1),
    token_number VARCHAR(32) NOT NULL,
    service_type VARCHAR(24) NOT NULL DEFAULT 'takeaway'
        CHECK (service_type IN ('dine_in', 'takeaway', 'delivery', 'room_service')),
    status VARCHAR(24) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'preparing', 'ready', 'served', 'cancelled')),
    notes TEXT,
    created_by VARCHAR(255),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    preparing_at TIMESTAMP WITH TIME ZONE,
    ready_at TIMESTAMP WITH TIME ZONE,
    served_at TIMESTAMP WITH TIME ZONE,
    cancelled_at TIMESTAMP WITH TIME ZONE,
    CONSTRAINT uq_kitchen_ticket_daily_num UNIQUE (organization_id, business_id, trading_date, kot_number)
);

CREATE INDEX IF NOT EXISTS idx_kitchen_tickets_kds
    ON public.kitchen_tickets (organization_id, business_id, status, created_at ASC);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.kitchen_tickets TO nexestate_app;
ALTER TABLE public.kitchen_tickets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_kitchen_tickets ON public.kitchen_tickets;
CREATE POLICY tenant_isolation_kitchen_tickets ON public.kitchen_tickets
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());

CREATE TABLE IF NOT EXISTS public.kitchen_ticket_items (
    id VARCHAR(36) PRIMARY KEY,
    organization_id VARCHAR(36) NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    ticket_id VARCHAR(36) NOT NULL
        REFERENCES public.kitchen_tickets(id) ON DELETE CASCADE,
    product_id VARCHAR(36)
        REFERENCES public.products(id) ON DELETE SET NULL,
    otc_item_id VARCHAR(36)
        REFERENCES public.otc_items(id) ON DELETE SET NULL,
    item_name VARCHAR(255) NOT NULL,
    quantity INT NOT NULL CHECK (quantity >= 1),
    prep_note VARCHAR(255),
    prep_minutes INT,
    spice_level VARCHAR(32),
    customer_note VARCHAR(255),
    status VARCHAR(24) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'preparing', 'ready', 'served', 'cancelled'))
);

CREATE INDEX IF NOT EXISTS idx_kitchen_ticket_items_ticket
    ON public.kitchen_ticket_items (ticket_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.kitchen_ticket_items TO nexestate_app;
ALTER TABLE public.kitchen_ticket_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tenant_isolation_kitchen_ticket_items ON public.kitchen_ticket_items;
CREATE POLICY tenant_isolation_kitchen_ticket_items ON public.kitchen_ticket_items
    FOR ALL TO nexestate_app
    USING (organization_id = public.current_organization_id())
    WITH CHECK (organization_id = public.current_organization_id());
