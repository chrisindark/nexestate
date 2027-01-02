# Nexestate

> **Owner's private property and multi-business management system**  
> Primary market: India (INR ₹, `Asia/Kolkata`)  
> Architecture: Modular-monolith Next.js frontend + NestJS v12 backend, TypeScript, Supabase/PostgreSQL

---

## Architecture Overview

Nexestate is structured as a monorepo containing:

- **`apps/api`**: NestJS v12 backend modular monolith (ESM, Vitest, API scoped to `/api/v1`, running on port `4000`).
- **`apps/property-web`**: Next.js property-management frontend (App Router, React 19, Tailwind CSS 4, port `3000`).
- **`apps/pos-web`**: Standalone Next.js POS frontend (billing, inventory, GST; port `3001`).
- **`apps/pms-web`**: Standalone Next.js hospitality PMS frontend (hotels, lodges, dormitories; port `3002`).
- **`docs/`**: Architecture Decision Records (ADRs) and technical notes (including the [`OpenAPI export`](./docs/openapi.md) contract for chain-mcp).
- **`roadmap.md`**: Complete product and engineering roadmap from Phase 0 baseline through operational modules.

### Strict Version Pinning Policy

In accordance with project standards, all packages in all `package.json` files are **strictly pinned to exact versions** without any carets (`^`) or tildes (`~`) to ensure deterministic installations and eliminate breaking dependency drift.

---

## Getting Started

### Prerequisites

- **Node.js**: `>= 22.0.0`
- **pnpm**: `>= 11.0.0`
- **Docker / OrbStack** (for local PostgreSQL 17.12 Alpine — matches production Supabase — Redis 7 Alpine, API, and all three web apps; see [`docs/docker.md`](./docs/docker.md))

### 1. Installation

Install all workspace dependencies:

```bash
pnpm install
```

### 2. Environment Setup

Each app resolves env files per `NODE_ENV` (shell/platform variables always win;
the first file that defines a key wins; missing files are skipped and in-code
development defaults apply when none exist):

- `development` (default): `.env.development.local` → `.env.development` → `.env.local` → `.env`
- `production`: `.env.production.local` → `.env.production` → `.env`
- `test`: `.env.test.local` → `.env.test`
- `ENV_FILE=<path>` restricts loading to that single file.

For local development, copy the examples into the dev/local files:

```bash
# Backend configuration
cp apps/api/.env.example apps/api/.env.development
cp apps/api/.env.example apps/api/.env.local # local secrets/overrides

# Frontend configuration
cp apps/property-web/.env.example apps/property-web/.env.development
cp apps/property-web/.env.example apps/property-web/.env.local
cp apps/pos-web/.env.example apps/pos-web/.env.development
cp apps/pos-web/.env.example apps/pos-web/.env.local
cp apps/pms-web/.env.example apps/pms-web/.env.development
cp apps/pms-web/.env.example apps/pms-web/.env.local
```

### 3. Running Development Servers

`compose.yaml` publishes Postgres, Redis, API, property-web, pos-web, and pms-web on host loopback (`127.0.0.1`) ports so host tools and local processes can connect via `localhost`: Postgres `5432`, Redis `6379`, API `4000`, property-web `3000`, pos-web `3001`, pms-web `3002`. Override them with `POSTGRES_PORT`, `REDIS_PORT`, `API_PORT`, `WEB_PORT`, `POS_WEB_PORT`, and `PMS_WEB_PORT` when sibling local stacks need different ports. Containers still reach each other over the Compose network by service name.

#### Option A: Hybrid Local Development (Recommended Daily Workflow)

Run PostgreSQL (`postgres:17.12-alpine`) and Redis (`redis:7-alpine`) in containers, and run NestJS + Next.js locally:

```bash
# Start Postgres 17.12 Alpine + Redis 7 Alpine
docker compose up -d

# Apply raw SQL migrations
pnpm db:migrate

# Run both API (nest start --watch) and Web (next dev) locally
pnpm dev
```

Or run them individually:

```bash
# Backend only (nest start --watch on http://localhost:4000/api/v1)
pnpm dev:api

# Frontend only (next dev on http://localhost:3000)
pnpm dev:property-web

# POS web only (next dev on http://localhost:3001)
pnpm dev:pos-web

# PMS web only (next dev on http://localhost:3002)
pnpm dev:pms-web
```

#### Option B: Full Containerized Development (All 7 Services)

Spin up `postgres` (`postgres:17.12-alpine`), `redis` (`redis:7-alpine`), one-shot `migrate`, `api` (`apps/api/Dockerfile.dev`), `web` (`apps/property-web/Dockerfile.dev`), `pos-web` (`apps/pos-web/Dockerfile.dev`), and `pms-web` (`apps/pms-web/Dockerfile.dev`):

```bash
# one-time: copy the local stack env template and fill required values
cp .env.docker.example .env

docker compose --profile full up -d --build
docker compose --profile full ps
docker compose --profile full logs -f api web pos-web pms-web
```

Open:
- Property web: `http://localhost:3000`
- POS web: `http://localhost:3001`
- PMS web: `http://localhost:3002`
- API health: `http://localhost:4000/api/v1/health`
- Swagger UI: `http://localhost:4000/api/docs`

See [`docs/docker.md`](./docs/docker.md) for env precedence, verification commands, production-image build checks, and reset/troubleshooting steps.

---

## Database Migrations (Raw SQL + `pg`)

Versioned SQL migrations live in `apps/api/migrations/` and are tracked in `schema_migrations` by `apps/api/scripts/migrate.mjs`:

```bash
# Apply pending migrations (uses pg_advisory_lock + bounded lock_timeout)
pnpm db:migrate

# Apply pending migrations only up to (and including) one migration --
# e.g. release pending migrations one by one. Accepts a numeric prefix
# (--to=025), a filename prefix, or the full filename.
pnpm db:migrate -- --to=025_jobs.sql
pnpm db:migrate -- --to=025

# Check applied vs pending migrations
pnpm db:status

# Create a new numbered SQL migration file
pnpm db:create add_leases_table
```

`--to` never skips an earlier pending migration: it applies everything pending up to the target in order and leaves the rest for a later run (already-applied migrations at or before the target are a no-op). Unknown, ambiguous, or mistyped targets fail before connecting to the database.

For large-table `CREATE INDEX CONCURRENTLY` migrations, add `-- migrate:no-transaction` on line 1 of the `.sql` file so statements run outside a transaction block. On Supabase in production, set `MIGRATION_DATABASE_URL` (or `DIRECT_URL`) to the direct/session connection string so session advisory locks work reliably.

---

## Production Deployment

- **Vercel + Supabase (Web & API)** → See [`docs/vercel-supabase-deploy.md`](./docs/vercel-supabase-deploy.md) for deploying both `apps/property-web` (Next.js) and `apps/api` (NestJS serverless via `apps/api/vercel.json` + `apps/api/api/index.mjs`) to Vercel backed by Supabase PostgreSQL and Auth.
- **Containers (Render / Railway)** → Build `apps/api/Dockerfile`, `apps/property-web/Dockerfile`, `apps/pos-web/Dockerfile`, and `apps/pms-web/Dockerfile` with build context `.`. Run `node scripts/migrate.mjs` as a pre-deploy command against Supabase (`MIGRATION_DATABASE_URL` / `DATABASE_URL`).
- **PostgreSQL** → Managed on **Supabase**.

---

## Verification & Testing

Run all builds, linting, and tests across the monorepo:

```bash
# Build both apps
pnpm build

# Lint both apps
pnpm lint

# Run unit tests
pnpm test

# Check the committed OpenAPI artifact and client types are current
pnpm check:openapi

# Run e2e tests
pnpm test:e2e
```

---

## Roadmap Summary

1. **Phase 0 (Completed):** Repository and technical baseline, NestJS v12 + Next.js boilerplate, pinned dependencies, ADR.
2. **Phase 1 (Completed):** Property foundation (organization boundary & Supabase auth, property → building → floor → space hierarchy, business assignments, database migrations, real-data dashboard).
3. **Phase 2 (Completed):** Tenants and rent (tenant directory, multi-space leases, term history, deposits, prorated/scheduled rent charges, immutable payment receipts, partial/overpayment allocations, auditable reversals & adjustments, arrears).
4. **Phase 3 (Completed):** Finance (accounts, income/expense categories, immutable ledger, corrections/reversals/refunds, property & business cash-flow summaries, anti-double-counting rent/POS reconciliation, CSV export).
5. **Phase 4 (Completed):** Lodge / guesthouse (room inventory & housekeeping, guest directory, non-overlapping reservations, check-in/out transitions, folios & Finance reconciliation).
6. **Phase 5 (Completed):** Dormitory (bed inventory, resident directory, conflict-free bed allocations & history-preserving transfers, fee schedules, deposits, collections & Finance reconciliation).
7. **Phase 6 (Completed):** Cafe (menu categories/items with GST config, recipe/BOM mapping with automatic ingredient deduction & void restoration, supplier purchases & wastage logging, traceable stock movements, and IST daily sales & item summaries).
8. **Phase 7 (Next):** Automations.
9. **Phase 8:** Commercialization review.

Refer to [`roadmap.md`](./roadmap.md) for full phase gates and acceptance criteria.
