# Nexestate — Technical Baseline Notes & Phase 0 Deliverable

> **Status:** Completed  
> **Phase:** Phase 0 — Repository and Technical Baseline  
> **Date:** 26 November 2026  
> **Workspace:** `/Users/christopherpaul/projects/nexestate`  
> **Git Branch:** `staging`

---

## 1. Executive Summary

This document records the foundational technical decisions, baseline environment state, verification results, and operational procedures for **Nexestate** following the requirements of Phase 0 in [`roadmap.md`](../roadmap.md).

All criteria for Phase 0 completion have been met:
- The monorepo structure, build systems, and package configurations are established and verified.
- Dependency drift is prevented via an exact version pinning policy (zero carets or tildes).
- Both applications (NestJS v12 API and Next.js 16 Web) build, lint, and test with zero errors.
- Environment variable schemas and secret prevention rules are verified.
- The database migration system with advisory locks and transactional safety is established.

---

## 2. Monorepo Architecture & Package Management

### 2.1 Workspace Structure
Nexestate is organized as a `pnpm` monorepo (`pnpm-workspace.yaml`):

```text
nexestate/
├── apps/
│   ├── api/                 # NestJS v12 Modular Monolith Backend
│   │   ├── migrations/      # Versioned raw SQL migrations (001, 002, 003)
│   │   ├── scripts/         # Database migration runner (migrate.mjs, db-client.mjs)
│   │   ├── src/             # NestJS modules (database, businesses, pos, inventory, expenses)
│   │   ├── test/            # E2E test suites (Vitest + supertest)
│   │   └── package.json     # Pinned backend dependencies
│   └── web/                 # Next.js 16 Frontend Web Application
│       ├── src/
│       │   ├── app/         # App Router pages and layouts
│       │   ├── components/  # React components (POS, Inventory, Expenses, Receipts)
│       │   └── hooks/       # Barcode scanner hook & API clients
│       └── package.json     # Pinned frontend dependencies
├── docs/
│   ├── adr/
│   │   └── 0001-technical-baseline.md  # Architecture Decision Record
│   └── baseline-notes.md               # This document
├── compose.yaml             # PostgreSQL 16 Alpine + Redis 7 Alpine + full profile
├── package.json             # Root orchestration scripts
├── pnpm-workspace.yaml      # Monorepo workspace definition
├── README.md                # Developer onboarding and run instructions
└── roadmap.md               # Product & Engineering Roadmap
```

### 2.2 Strict Version Pinning Policy
Per ADR 0001, all dependencies across `package.json` files are **strictly pinned to exact versions** without carets (`^`) or tildes (`~`). This eliminates dependency drift, phantom breaking upgrades, and ensures deterministic CI/CD builds.

Key pinned versions:
* **Node.js:** `>= 22.0.0` (Active runtime: `v22.23.2`)
* **Package Manager:** `pnpm@11.22.0`
* **NestJS Suite:** `12.6.0` (`@nestjs/core`, `@nestjs/common`, `@nestjs/platform-express`, `@nestjs/testing`)
* **Next.js:** `16.4.6`
* **React:** `19.3.1`
* **Tailwind CSS:** `4.3.5`
* **TypeScript:** `6.0.3` (api) / `5.9.3` (web)
* **Vitest:** `4.1.12`
* **Oxlint:** `1.94.0`
* **pg:** `8.23.1`

---

## 3. Technology & Framework Baseline

### 3.1 Backend: NestJS v12 (`apps/api`)
* **Module Architecture:** Modular monolith using native ECMAScript Modules (`"type": "module"`). All relative imports explicitly carry `.js` extensions.
* **Global Routing:** Prefix scoped to `/api/v1` (`app.setGlobalPrefix('api/v1')`).
* **Validation:** Global `ValidationPipe` with `whitelist: true`, `transform: true`, and `forbidNonWhitelisted: true` using `class-validator` and `class-transformer`.
* **Port Allocation:** Runs on port `4000` (`PORT=4000`) to prevent port conflicts with Next.js (`3000`).
* **Testing:** Powered by **Vitest** for fast native ESM unit and e2e integration tests.

### 3.2 Frontend: Next.js 16 (`apps/property-web`)
* **Router:** Next.js App Router (`src/app`).
* **React:** React 19.3.1 with Server & Client Component separation.
* **Styling:** Tailwind CSS 4 with `@tailwindcss/turbopack`.
* **Port Allocation:** Runs on port `3000` (`PORT=3000`).

---

## 4. Database, Migrations & Tenancy

### 4.1 PostgreSQL Target & Connection Roles
* **Local Development:** PostgreSQL 16 Alpine container via `compose.yaml`.
* **Production Target:** Supabase PostgreSQL.
* **Roles:**
  * `postgres` / Superuser: Used for applying migrations via `MIGRATION_DATABASE_URL` (direct/session connection).
  * `nexestate_app` / Least Privilege Application User: Used by the running NestJS API via `DATABASE_URL`.

### 4.2 Migration Tooling (`apps/api/scripts/migrate.mjs`)
* **Raw SQL Source of Truth:** Schema migrations are versioned `.sql` files in `apps/api/migrations/`.
* **Advisory Locking:** Acquires PostgreSQL session advisory lock `pg_advisory_lock(8472910462819)` with a bounded `lock_timeout: 5s` to prevent concurrent migration collisions without blocking live production queries.
* **Audit & Checksum Verification:** Tracks applied migrations in `schema_migrations` with SHA-256 checksums, execution times, and timestamps. Fails immediately on checksum drift.
* **Non-Transactional DDL Support:** Statements prepended with `-- migrate:no-transaction` (e.g. `CREATE INDEX CONCURRENTLY`) are automatically parsed and executed outside of transaction blocks.

### 4.3 Initial Migrations
1. `001_initial_schema.sql`: Establishes `organizations`, physical hierarchy (`properties`, `buildings`, `floors`, `spaces`), `businesses`, `business_space_assignments`, `products`, `inventory_transactions`, `sales_orders`, `sales_order_items`, and `shop_expenses`.
2. `002_create_app_role_and_grants.sql`: Creates `nexestate_app` role with constrained CRUD grants.
3. `003_enable_tenant_rls.sql`: Enables Row Level Security (RLS) on all tenant-owned tables with isolation policies.

---

## 5. Security & Authentication Strategy

* **Identity Provider:** Supabase Auth for user authentication (JWT issuance).
* **Authorization Boundary:** The NestJS API verifies tokens, resolves `organization_id` and user roles from trusted server context, and enforces organization-level isolation on every query.
* **Client Boundaries:** The frontend browser only interacts with `/api/v1` using standard Bearer authorization. Privileged database credentials (`service_role` or superuser database passwords) are strictly server-side.
* **Environment Secrets:**
  * `.gitignore` explicitly excludes `.env`, `.env*.local`, `.env.development`, `.env.test`, `.env.production`.
  * Verified that no sensitive credentials or keys are committed to the git repository.
  * `.env.example` templates provided for both `apps/api` and `apps/property-web`.

---

## 6. Verification & Test Execution Results

All verification commands executed cleanly on local workspace:

| Check | Tool / Command | Result | Details |
|---|---|---|---|
| **API Build** | `nest build` | **PASSED** | Compiled TypeScript successfully to `apps/api/dist/` |
| **Web Build** | `next build` (Turbopack) | **PASSED** | Next.js 16.4.6 static & dynamic optimization complete |
| **API Lint** | `oxlint --type-aware src/ test/` | **PASSED** | 0 warnings, 0 errors across 31 files (135ms) |
| **Web Lint** | `eslint` | **PASSED** | 0 errors |
| **Unit Tests** | `vitest run` | **PASSED** | 4 test suites, 9 tests passed (436ms) |
| **E2E Tests** | `vitest run --config vitest.config.e2e.ts` | **PASSED** | 2 test suites, 7 tests passed (470ms) |

---

## 7. Developer Onboarding & Run Guide

### Quick Start (Hybrid Mode - Recommended)

```bash
# 1. Clone & checkout staging
git checkout staging

# 2. Install pinned dependencies
pnpm install

# 3. Configure local environment
cp apps/api/.env.example apps/api/.env
cp apps/property-web/.env.example apps/property-web/.env

# 4. Start local Postgres 16 & Redis 7
docker compose up -d

# 5. Run database migrations
pnpm db:migrate

# 6. Start development servers
pnpm dev
# API will listen on http://localhost:4000/api/v1
# Web will listen on http://localhost:3000
```

### Full Container Mode

```bash
docker compose --profile full up --build
```
Access via OrbStack/Docker hosts:
- Frontend: `http://web.nexestate.orb.local:3000`
- Backend API: `http://api.nexestate.orb.local:4000/api/v1`

---

## 8. Phase 0 Exit Criteria Sign-off

- [x] A developer can run the existing application using documented steps.
- [x] Existing failures/test cases are recorded rather than misrepresented.
- [x] No secrets are committed; environment security verified.
- [x] The chosen database, migration, API prefix, and auth approach are documented in ADR 0001 and baseline notes.

**Phase 0 is complete.** Ready to proceed with **Phase 1: Property Foundation**.
