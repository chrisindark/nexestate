# ADR 0001: Technical Baseline & Architecture Foundations

## Status
Accepted

## Date
2026-11-24

## Context
Nexestate is the owner's single system of record for managing properties, residential and commercial rentals, and future operational units (lodge, dormitory, cafe). 
Per the product roadmap (Phase 0 - Repository and Technical Baseline), the foundational repository architecture needs to be established with explicit, reproducible engineering decisions.

## Decisions

### 1. Monorepo Layout & Package Management
- **Monorepo Layout:** Two distinct applications within `apps/`:
  - `apps/api`: NestJS v12 modular monolith backend.
  - `apps/property-web`: Next.js frontend application (App Router).
- **Package Manager:** `pnpm` (v11.22.0) with workspaces configured via `pnpm-workspace.yaml` and root `package.json`.
- **Scripts:** Unified scripts at repository root (`pnpm dev`, `pnpm build`, `pnpm lint`, `pnpm test`).

### 2. Pinned Versioning Policy
- **Rule:** Every dependency in every `package.json` across the entire workspace is pinned to an exact version.
- **No Caret (`^`) or Tilde (`~`)**: Carets and tildes are strictly forbidden to ensure deterministic builds and avoid drift or breaking dependency changes over time.
- **Versions Pinned:**
  - `@nestjs/core` & `@nestjs/common`: `12.6.0` (Latest NestJS v12)
  - `next`: `16.4.6`
  - `react` & `react-dom`: `19.3.1`
  - `typescript`: `6.0.3` (api) / `5.9.3` (web)

### 3. Backend Architecture (NestJS v12)
- **Module System:** Native ESM (`"type": "module"`).
- **API Prefix:** All endpoints are scoped under `/api/v1` (`app.setGlobalPrefix('api/v1')`).
- **Validation:** Global `ValidationPipe` with DTO transformation and whitelist filtering (`class-validator`, `class-transformer`).
- **Configuration:** `@nestjs/config` for environment validation and loading.
- **Testing:** Vitest for both unit tests and e2e integration tests.
- **Port:** Defaulting to `4000` (`PORT=4000`) to avoid collision with Next.js on `3000`.

### 4. Frontend Architecture (Next.js)
- **Routing:** Next.js App Router (`src/app`).
- **Styling:** Tailwind CSS 4 with `@tailwindcss/turbopack`.
- **Typing:** Strict TypeScript.

### 5. Database & Authentication Strategy
- **Database:** Supabase-managed PostgreSQL with explicit SQL migrations committed in the repository.
- **Auth Integration:** Supabase Auth for identity provider; NestJS backend acts as the authorization and business logic boundary, verifying tokens and enforcing organization boundaries on every request.
- **Localization Defaults:** Currency stored as integer paise (INR ₹); timezone standardized on `Asia/Kolkata`.

## Consequences
- Clean separation of concerns between backend authorization boundary and frontend presentation.
- Reproducible local and CI environments guaranteed by exact version pinning.
- Clear path for Phase 1 (Property Foundation & Hierarchy).
