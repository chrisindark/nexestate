-- ============================================================================
-- Migration: 005_add_assignment_type.sql
-- Purpose: Add assignment_type to business_space_assignments (lease, internal_operation)
-- ============================================================================

ALTER TABLE public.business_space_assignments
    ADD COLUMN IF NOT EXISTS assignment_type VARCHAR(32) NOT NULL DEFAULT 'lease';
