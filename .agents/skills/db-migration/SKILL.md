---
name: db-migration
description: Instructions for authoring raw SQL migrations, granting permissions to nexestate_app, and enforcing PostgreSQL Row-Level Security (RLS) in Nexestate.
---

# Database Migrations & Row-Level Security (RLS)

Nexestate uses versioned raw SQL migrations (`apps/api/migrations/*.sql`) executed with `pg_advisory_lock` and bounded `lock_timeout` via `apps/api/scripts/migrate.mjs`. Runtime traffic connects as the non-superuser `nexestate_app` role so PostgreSQL RLS policies enforce organization isolation.

## 1. Migration Rules
- Create new migrations using `pnpm db:create <name>` (or numbered `NNN_<name>.sql` in `apps/api/migrations/`).
- Every tenant-owned table MUST:
  1. Reference `organization_id` (directly or via an indexed parent foreign key).
  2. Enable RLS: `ALTER TABLE public.<table> ENABLE ROW LEVEL SECURITY;`
  3. Define a policy for `TO nexestate_app` using `public.current_organization_id()` (see `003_enable_tenant_rls.sql`).
  4. Grant `SELECT, INSERT, UPDATE, DELETE` (and sequence usage if applicable) to `nexestate_app`.
- Never use session-level `SET`: runtime code uses `set_config('app.current_organization_id', $1, true)` inside transactions so Supabase transaction pooling works cleanly.

## 2. Applying & Verifying
```bash
# Run migrations against MIGRATION_DATABASE_URL (direct/session pooler, port 5432):
pnpm db:migrate
pnpm db:status

# Release pending migrations one at a time: apply in order only up to and
# including the target (numeric prefix, filename prefix, or full filename).
# Never bypass ordering to run a later migration while earlier ones are pending.
pnpm db:migrate -- --to=025_jobs.sql
```
Never point `MIGRATION_DATABASE_URL` at Supabase's transaction pooler (port `6543`).
