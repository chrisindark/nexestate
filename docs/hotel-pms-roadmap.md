# Nexestate Hospitality PMS (`apps/pms-web`) — Master Plan & Milestone Tracker

> **Status:** Approved — Ready for Milestone `M0.1`  
> **Created:** 30 December 2026  
> **Scope:** Add full Hotel PMS capabilities to Nexestate and extract a standalone Hospitality PMS web app (`apps/pms-web`, port `3002`) + shared UI package (`packages/pms-ui`) covering **Hotel, Lodge, and Dormitory**, usable with **zero property/building/floor/space setup**.  
> **Precedent:** Standalone POS extraction (commit `b946f3f` — `apps/pos-web` on port `3001` + `packages/pos-ui`).

---

## 1. Live Milestone Progress Tracker

Update this table as each milestone is completed and verified.

| ID     | Phase                                    | Milestone                                                                                                             | Status        | Depends On         | Notes / PR                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------ | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `M0.1` | 0 — Standalone Extraction                | Add `'hotel'` module key, presets, role templates, DB constraint & `packages/pms-ui` scaffold                         | `[x]` Done    | Baseline committed | Verified 2027-01-01: migration `073_hotel_module_key_and_preset.sql` idempotent (drop/add constraint + default); `hotel` preset enables `['hotel','finance']` with no property setup; `isPmsRouteEnabled` + `SINGLE_MODULE_ROUTES`/`MODULE_ROUTES`/`MODULE_CATALOG`/`ONBOARDING_PRESETS`/`INVITE_TEMPLATE_META` hotel coverage; hotel unit tests for `hasModuleAccess`, `isPmsRouteEnabled`, `assertCanManageBusinesses`; made date-dependent `rent.service.coverage.spec.ts` proration deterministic; gate green (`lint:api`, `test:api` 1034 passed, `@nexestate/pms-ui` typecheck, `check:pins`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `M0.2` | 0 — Standalone Extraction                | Scaffold `apps/pms-web` (:3002) with auth, settings, cross-app links, Docker/env/CI wiring                            | `[x]` Done    | `M0.1`             | Verified 2027-01-02: `apps/pms-web` (Next.js 16, `:3002`) mirrors `apps/pos-web` with standalone `[[...slug]]` shell serving `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/pending-approval`, `/two-factor`, `(app)/stays`, `(app)/settings`, `(app)/settings/two-factor`, plus `/auth/callback` route handler; `src/proxy.ts` (`PMS_PROTECTED_PREFIXES`), CSP + `Permissions-Policy` (`camera=(self)`), Sentry stubs, `PmsNavigation`/`PmsOnboardingGate`/`PmsUserMenu`, `src/lib/cross-app.ts` (`NEXT_PUBLIC_PROPERTY_URL`, `NEXT_PUBLIC_POS_URL`, `NEXT_PUBLIC_PMS_URL`); `NEXT_PUBLIC_PMS_URL` (`http://localhost:3002`) wired into `property-web`/`pos-web` `cross-app.ts`, `env.ts`, `.env.example`, tests, and `Dockerfile`; API CORS default, `compose.yaml` pms-web service, `.env.docker.example`, pms-web `Dockerfile`/`Dockerfile.dev`, docker workflow matrix, `docs/docker.md`, root `package.json` scripts + `check-pinned-deps.mjs`, and CI web-apps job; pms-web 4, property-web 147, pos-web 14, api 1034 passed; runtime `:3002` routes 200 (`/auth/callback` 307) with security headers verified; gate green (`pnpm run lint`, `test:api`, `build:pms-web`, `check:pins`) |
| `M0.3` | 0 — Standalone Extraction                | Extract & modularize Lodge UI from `apps/property-web` into `packages/pms-ui` + `apps/pms-web`                        | `[ ]` Pending | `M0.2`             | Break up 2,573-line `lodge/page.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `M0.4` | 0 — Standalone Extraction                | Extract & modularize Dormitory UI from `apps/property-web` into `packages/pms-ui` + `apps/pms-web`                    | `[ ]` Pending | `M0.2`             | Break up 2,406-line `dormitory/page.tsx`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `M0.5` | 0 — Standalone Extraction                | Retire `/lodge` & `/dormitory` routes from `apps/property-web` with `ExternalAppLink` & redirects                     | `[ ]` Pending | `M0.3`, `M0.4`     | Parity + e2e smoke gate                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `M1.1` | 1 — Hotel Core MVP                       | Core Hotel schema migration (`hotel_settings`, room types, rooms, blocks, rates, rules, guests, reservations)         | `[ ]` Pending | `M0.1`             | RLS, `nexestate_app`, paise, `DATE`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `M1.2` | 1 — Hotel Core MVP                       | Deterministic `HotelPricingService` (slab/fixed GST, seasons, rate/meal plans, guardrails, cancel rules)              | `[ ]` Pending | `M1.1`             | Pure unit-tested money engine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `M1.3` | 1 — Hotel Core MVP                       | `HotelModule` CRUD & reservation lifecycle API (check-in/out/revert, move, extend, cancel, GRC, audit log)            | `[ ]` Pending | `M1.2`             | Scope guards + overlap/overbooking checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `M1.4` | 1 — Hotel Core MVP                       | `apps/pms-web` Hotel setup UI (standalone onboarding, room types, rooms, rate/meal plans, rules, add-ons)             | `[ ]` Pending | `M0.2`, `M1.3`     | Zero-property setup wizard                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `M1.5` | 1 — Hotel Core MVP                       | `apps/pms-web` Front Desk UI (Today screen, walk-in, Calendar, Tape Chart, Guests & GRC/Form C + ID vault)            | `[ ]` Pending | `M1.4`             | Reuses `DocumentsModule`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `M2.1` | 2 — Folios, AR & Night Audit             | Folios & Corporate AR schema migration (guest/company/group folios, billing rules, city ledger, cashier, night audit) | `[ ]` Pending | `M1.1`             | Append-only invoice/payment lineage                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `M2.2` | 2 — Folios, AR & Night Audit             | Split/routed billing, tax invoice numbering (FY), credit notes, TDS (`194C`/`194-I`) & `FinanceModule` posting        | `[ ]` Pending | `M2.1`, `M1.3`     | `source_type = 'hotel_payment'`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `M2.3` | 2 — Folios, AR & Night Audit             | Cashier shifts (denomination close) & Night Audit precheck, manual/scheduled run (`JobsModule`), KPI snapshots        | `[ ]` Pending | `M2.2`             | Idempotent per `(business_id, business_date)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `M2.4` | 2 — Folios, AR & Night Audit             | Folios, City Ledger, Cashier & Night Audit UI + `PaymentLinksModule` & GSTR-1 export integration                      | `[ ]` Pending | `M2.3`, `M1.5`     | Reuses `AccountingModule` & `ExportsModule`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `M3.1` | 3 — Housekeeping, Groups & POS Bridge    | Housekeeping tasks, discrepancies, lost & found, laundry, shift handover API + mobile `/hk` UI                        | `[ ]` Pending | `M1.5`             | Arrival-prioritized queue + photo proof                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `M3.2` | 3 — Housekeeping, Groups & POS Bridge    | Group bookings, room blocks, rooming list import, group folio routing API + UI                                        | `[ ]` Pending | `M2.2`             | Cutoff dates + deposit tracking                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `M3.3` | 3 — Housekeeping, Groups & POS Bridge    | POS room-charge bridge (`sales_orders.hotel_folio_id`) across `apps/api/src/pos` & `apps/pos-web`                     | `[ ]` Pending | `M2.2`             | Mirrors migration `061`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `M4.1` | 4 — Direct Booking, Channels & Analytics | Public commission-free booking engine (`/book/[slug]`) with live deterministic quote + deposit link                   | `[ ]` Pending | `M1.2`, `M2.4`     | Reuses `PaymentLinksModule`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `M4.2` | 4 — Direct Booking, Channels & Analytics | Guest self pre-check-in portal (`PortalModule`) + Form C register export                                              | `[ ]` Pending | `M1.5`             | Token-scoped guest ID & ETA upload                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `M4.3` | 4 — Direct Booking, Channels & Analytics | iCal feed sync (import/export) & channel manager ARI outbox schema (Channex.io-ready)                                 | `[ ]` Pending | `M1.3`             | Changed-dates-only outbox                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `M4.4` | 4 — Direct Booking, Channels & Analytics | Analytics dashboards (Manager Flash, Occupancy, ADR, RevPAR, source mix) & CSV booking import presets                 | `[ ]` Pending | `M2.3`             | Reuses `ImportsModule`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `M5.1` | 5 — Optional AI & Channel Adapters       | Channel manager live adapters (Channex.io first, then STAAH / AioSell)                                                | `[ ]` Pending | `M4.3`             | Partner credentials required                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `M5.2` | 5 — Optional AI & Channel Adapters       | Governed MCP / AI front-desk assistant (single write path, rate guardrails, full audit log)                           | `[ ]` Pending | `M2.4`, `M3.1`     | Zero LLM-computed prices                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

**Status legend:** `[ ]` Pending · `[~]` In Progress · `[x]` Done · `[!]` Blocked

---

## 2. Locked Architectural Decisions

1. **Unified Standalone PMS App (`apps/pms-web`, port `3002`):** One standalone Next.js 16 app + shared `packages/pms-ui` package hosting **Hotel, Lodge, and Dormitory**. Orgs enable any subset (`hotel`, `lodge`, `dormitory`) via `enabled_modules` and onboarding presets with zero properties/buildings/floors/spaces required. Portfolio owners using `apps/property-web` can still optionally link rooms to physical `spaces` (`space_type = 'accommodation'`).
2. **Additive `hotel_*` Tables (Preserve `lodge_*`):** Keep existing `lodge_*` and `dorm_*` tables untouched and stable for current tenants. Build Hotel PMS on clean additive `hotel_*` tables sharing `businesses` (`business_type = 'hotel'`), nullable `space_id`, `documents`, `finance_transactions`, `payment_links`, `portal`, `jobs`, `notifications`, and `sales_orders`.
3. **India-First Compliance from Day 1 (Phase 1):** Build tariff-slab GST (`<= ₹7,500 → 5%`, `> ₹7,500 → 18%`, configurable threshold/rates, plus fixed per-room-type mode), SAC `996311`, CGST+SGST vs IGST split, April–March FY invoice numbering, masked Aadhaar ID types, and Form C foreign national + visa/OCI fields into Phase 1.
4. **Distribution Order:** Build commission-free **Direct Booking (`/book/[slug]`) + iCal sync** before investing in paid channel manager integrations (Channex.io, STAAH, AioSell).

---

## 3. Target Capabilities Summary

### Core Hotel Operations & Compliance

- **Property kind presets**: setup/presentation presets (`hotel`, `boutique`, `resort`, `str_villa`) without forking core pricing/availability logic.
- **Today Front-Desk Screen**: arrivals, departures, in-house, live room board, payment chips (`Paid`, `₹X due`, `Unpaid`), one-screen walk-in, copy pre-check-in link, guided check-in with ID & GRC.
- **Calendar vs Tape Chart**: Calendar sells by _Room Type_ (rate/availability grid); Tape Chart operates _physical rooms_ (move, extend, overlap-checked).
- **Deterministic Pricing Engine**: per-night resolution order `season/occupancy → long-stay/early-bird/last-minute → guardrail floor/ceiling → rate plan → meal plan → voucher → tax`. Snapshot every night's computed rate & tax.
- **Split & Routed Folios**: `guest`, `company`, and `group` folios; company billing rules (room → company, F&B/alcohol → guest); line splitting by `%` or fixed amount; bulk move; proforma vs GST tax invoice; credit notes.
- **Night Audit & Business Date**: read-only precheck with `block` / `warn` / `info` severities (open tills, open POS bills, departures due), idempotent close, automatic room-night posting, no-show fee posting, stored JSON audit pack + daily KPI snapshot (`occupancy`, `ADR`, `RevPAR`).
- **Housekeeping Mobile (`/hk`)**: arrival-prioritized clean queue, claim/start/finish with photo proof, room discrepancies, laundry, minibar, lost & found, shift handover.
- **Corporate / City Ledger & Group Bookings**: credit limits, AR aging/statements, TDS u/s `194C`/`194-I`, group room blocks, rooming lists, cutoff dates, travel agents.
- **India Compliance**: GST slab mode, SAC `996311`, F&B 5%, services 18%, CGST/SGST vs IGST, GSTR-1 export, Form C register + visa/OCI, April–March FY.
- **Channel Manager ARI Outbox**: push only changed dates to Channex.io / STAAH / AioSell, plus direct `/book` engine and iCal feeds.

### Merchandising, Rules & Room Controls

- **Connecting/Adjoining Rooms**: symmetric room-pair links for family bookings.
- **Dynamic Feature Pricing Rules**: date-range or specific-date overrides with `increase | decrease | fixed_price` and `percentage | fixed_paise`.
- **Tiered Cancellation/Refund Rules**: days-before-check-in brackets mapping to refund `%` or fee formula.
- **Stay Restrictions**: stop-sell, closed-to-arrival (CTA), closed-to-departure (CTD), min/max length of stay (LOS).
- **Room-Type Service Add-ons**: optional extras with per-stay/per-night/per-guest basis.
- **Room Disable / OOO Windows**: maintenance/renovation date blocks separate from reservations.

### Reuse Directly from Nexestate

- Standalone multi-module foundation: [014_workspaces_standalone_and_access.sql](../apps/api/migrations/014_workspaces_standalone_and_access.sql), [064_accommodation_dorm_rooms_and_room_lifecycle.sql](../apps/api/migrations/064_accommodation_dorm_rooms_and_room_lifecycle.sql), [068_lodge_reservation_audit_and_guests.sql](../apps/api/migrations/068_lodge_reservation_audit_and_guests.sql).
- Backend modules: `FinanceModule`, `AccountingModule`, `DocumentsModule`, `PaymentLinksModule`, `PortalModule`, `JobsModule`, `NotificationsModule`, `ExportsModule`, `ImportsModule`, `AuditModule`, and `PosModule` ([061_sales_order_folio_and_payment_correction.sql](../apps/api/migrations/061_sales_order_folio_and_payment_correction.sql) already bridges `sales_orders` to `lodge_reservation_id`).
- Shared web packages: `@nexestate/types`, `@nexestate/api-client`, `@nexestate/auth`, `@nexestate/supabase`, `@nexestate/ui`, and settings/vault/palette components from `@nexestate/pos-ui`.

### Explicitly Out of Scope (Skip)

- Full e-commerce cart, CMS, blog, newsletter, and marketing theme engine.
- PBX/Asterisk telephony, spa/recreation club memberships, and banquet enterprise suite (separate epic later if needed).

---

## 4. Target System Architecture

```mermaid
flowchart LR
    subgraph WebApps["Frontend Apps (Next.js 16)"]
        PW["apps/property-web :3000<br/>(Properties, Tenancy, Finance, Businesses)"]
        POS["apps/pos-web :3001<br/>(Standalone Retail & Cafe POS)"]
        PMS["apps/pms-web :3002<br/>(Standalone Hospitality PMS:<br/>Hotel · Lodge · Dormitory)"]
    end

    subgraph Shared["Shared Packages"]
        TYPES["@nexestate/types"]
        API_CLIENT["@nexestate/api-client"]
        AUTH["@nexestate/auth"]
        UI["@nexestate/ui"]
        PMS_UI["@nexestate/pms-ui"]
    end

    API["apps/api :4000 (NestJS 12 ESM)<br/>HotelModule + LodgeModule + DormitoryModule<br/>+ Finance / Accounting / Docs / Portal / Jobs / POS"]
    DB[("PostgreSQL + RLS<br/>(nexestate_app role)")]

    PW --> API
    POS --> API
    PMS --> API
    PMS --> PMS_UI
    PW --> Shared
    POS --> Shared
    PMS --> Shared
    API --> DB
```

### Non-Negotiable Nexestate Invariants (Apply to Every Milestone)

- **RLS & Tenant Isolation:** Every new table has `organization_id`, `GRANT ... TO nexestate_app`, `ENABLE ROW LEVEL SECURITY`, and strict `public.current_organization_id()` policies. Append-only audit logs revoke `UPDATE`, `DELETE`, `TRUNCATE`.
- **Money & Dates:** All amounts stored as `BIGINT` integer paise (`1 INR = 100 paise`). Calendar dates stored as `DATE` (`Asia/Kolkata`). Tax rates stored in basis points (`bps`, e.g. `500` = `5%`, `1800` = `18%`).
- **Exact Dependency Pinning:** No `^` or `~` in any `package.json` (`pnpm run check:pins`).
- **ESM & Next.js 16:** Relative API imports end in `.js`, `import.meta.dirname`, Vitest `vi.fn()`; Next.js 16 uses `src/proxy.ts` and preserves CSP/security headers.
- **OpenAPI Contract:** Regenerate and verify after API DTO/endpoint changes (`pnpm run generate:openapi && pnpm run check:openapi`).

---

## 5. Detailed Milestone Breakdown

### Phase 0 — Extract Standalone `apps/pms-web` & `packages/pms-ui`

#### `M0.1` — Module Key, Presets, DB Constraint & `packages/pms-ui` Scaffold

- **Prerequisite:** Commit/land current working-tree lodge audit & multi-guest changes (`068_lodge_reservation_audit_and_guests.sql`, `lodge.service.ts`, `lodge/page.tsx`).
- **Scope:**
  - Migration `069_hotel_module_and_business_type.sql`: extend `member_scopes.module` `CHECK` constraint to include `'hotel'` (keeping existing 7 modules intact).
  - Add `'hotel'` to `AppModuleKey` & `ALL_APP_MODULES`, `'hotel'` to `BusinessType`, `'hotel_only'` to `OnboardingPreset`, and invite templates (`hotel_front_desk`, `hotel_housekeeping`, `hotel_night_auditor`) in [apps/api/src/common/types.ts](../apps/api/src/common/types.ts) and [packages/types/src/index.ts](../packages/types/src/index.ts).
  - Update `BUSINESS_FACING_MODULES` & `BUSINESS_MANAGE_MODULES` in [apps/api/src/auth/access-control.util.ts](../apps/api/src/auth/access-control.util.ts).
  - Update `MODULE_CATALOG`, `ONBOARDING_PRESETS`, `INVITE_TEMPLATE_META`, `SINGLE_MODULE_ROUTES`, `MODULE_ROUTES`, and add `isPmsRouteEnabled()` in [packages/auth/src/workspace-access.ts](../packages/auth/src/workspace-access.ts).
  - Scaffold `packages/pms-ui` (`package.json`, `tsconfig.json`, `src/index.ts`) mirroring `packages/pos-ui`.
  - Allow `business_type = 'hotel'` in `BusinessesService` & DTO validation.
- **Acceptance Criteria:**
  - Migration applies cleanly and rolls back/re-runs idempotently.
  - `hotel_only` preset enables `['hotel', 'finance']` with zero property setup required.
  - Unit tests cover `hasModuleAccess`, `isPmsRouteEnabled`, and `assertCanManageBusinesses` for `'hotel'`.
  - `pnpm --filter @nexestate/pms-ui run typecheck` and `pnpm run check:pins` pass.
- **Out of scope:** Hotel DB domain tables, moving Lodge/Dorm UI yet.

#### `M0.2` — Scaffold `apps/pms-web` (:3002) & Cross-App Wiring

- **Depends on:** `M0.1`
- **Scope:**
  - Create `apps/pms-web` (Next.js 16, port `3002`) mirroring `apps/pos-web`: auth routes (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/pending-approval`, `/two-factor`, `/auth/callback`), `src/proxy.ts`, CSP, Sentry stubs, `(app)/settings`, `(app)/properties` (or `(app)/stays` — standalone entity list for Hotels/Lodges/Dorms), `PmsNavigation`, `PmsOnboardingGate`, `PmsUserMenu`, `cross-app.ts` (`NEXT_PUBLIC_PROPERTY_URL`, `NEXT_PUBLIC_POS_URL`).
  - Add `NEXT_PUBLIC_PMS_URL` (default `http://localhost:3002`) to `apps/property-web` & `apps/pos-web` `src/lib/cross-app.ts`, `.env.example` files, API CORS allowlist, `compose.yaml`, `Dockerfile` & `Dockerfile.dev`.
  - Add `dev:pms-web`, `build:pms-web`, `lint:pms-web`, `test:pms-web` to root [package.json](../package.json) and update CI workflow.
- **Acceptance Criteria:**
  - `apps/pms-web` builds, lints, runs on `:3002`, authenticates via Supabase SSR, and links cleanly to `property-web` (:3000) and `pos-web` (:3001).
  - `pnpm run check:pins` and `pnpm run build:pms-web` pass.
- **Out of scope:** Hotel pages (just shell + placeholder/landing route).

#### `M0.3` — Extract & Modularize Lodge UI into `packages/pms-ui` & `apps/pms-web`

- **Depends on:** `M0.2`
- **Scope:**
  - Decompose `apps/property-web/src/app/(app)/lodge/page.tsx` (2,573 lines) into focused components inside `packages/pms-ui/src/lodge/` (Reservations table/filters, Rooms grid/modal, Guests + ID Vault, Folio/Settlement modal, Audit timeline, Extension/Revert modals).
  - Wire routes `/lodge` inside `apps/pms-web/src/app/(app)/lodge/page.tsx`.
  - Add focused component/util Vitest specs in `apps/pms-web/src/tests/`.
- **Acceptance Criteria:**
  - All existing Lodge flows (standalone & space-linked rooms, reservations, multi-guest, check-in/out/revert, extend, folio charges/voids, payments/reversals, audit trail, ID documents) work identically in `apps/pms-web`.
  - No `property-web` imports inside `packages/pms-ui`.
- **Out of scope:** New Hotel features or Lodge backend schema changes.

#### `M0.4` — Extract & Modularize Dormitory UI into `packages/pms-ui` & `apps/pms-web`

- **Depends on:** `M0.2`
- **Scope:**
  - Decompose `apps/property-web/src/app/(app)/dormitory/page.tsx` (2,406 lines) into focused components inside `packages/pms-ui/src/dormitory/` (Allocations, Rooms & Beds, Residents, Ledger/Deposits/Transfers, Extension & Move-out Settlement modals).
  - Wire route `/dormitory` inside `apps/pms-web/src/app/(app)/dormitory/page.tsx`.
- **Acceptance Criteria:**
  - All existing Dormitory flows (standalone & space-linked rooms, beds, daily/weekly/monthly cycles, move-in/out, transfer, deposits, ledger) work identically in `apps/pms-web`.
- **Out of scope:** Dormitory backend schema changes.

#### `M0.5` — Retire `/lodge` & `/dormitory` from `apps/property-web`

- **Depends on:** `M0.3`, `M0.4`
- **Scope:**
  - Mirror commit `b946f3f`: remove `/lodge` & `/dormitory` app routes from `apps/property-web`, add `ExternalAppLink` entries in `AppNavigation.tsx` pointing to `getPmsUrl('/lodge')` and `getPmsUrl('/dormitory')`.
  - Update `apps/property-web/src/lib/workspace-access.ts` so removed `/lodge` & `/dormitory` routes are treated as disabled there and default landing routes redirect cleanly (e.g., `/businesses`).
  - Update onboarding/help/dashboard cards and cross-app tests.
  - Update deployment docs (`docs/vercel-supabase-deploy.md`, `docs/docker.md`).
- **Acceptance Criteria:**
  - Standalone `lodge` or `dormitory` tenant operates 100% inside `apps/pms-web` without opening `apps/property-web` or registering properties/buildings/floors/spaces.
  - `pnpm run lint`, `pnpm run build`, API + web unit tests, and `pnpm run check:docs` pass.

---

### Phase 1 — Hotel Core MVP (`apps/api/src/hotel/` + `apps/pms-web`)

#### `M1.1` — Core Hotel Database Schema Migration

- **Depends on:** `M0.1`
- **Tables (all with `organization_id`, `BIGINT` paise, `DATE`, `GRANT ... TO nexestate_app`, RLS):**
  - `hotel_settings` (1:1 per `business_id`: `property_kind`, `business_date`, `check_in_time`, `check_out_time`, `night_audit_time`, `gst_mode` `'slab'|'fixed'`, `gst_slab_threshold_paise` default `750000`, `gst_rate_low_bps` default `500`, `gst_rate_high_bps` default `1800`, `na_block_open_tills`, `na_block_open_pos`, `na_block_departures`, `overbooking_pct`, `booking_slug`, `booking_mode`)
  - `hotel_room_types` (`business_id`, `code`, `name`, `category`, `base_occupancy`, `max_adults`, `max_children`, `max_extra_beds`, `base_rate_paise`, `extra_adult_paise`, `extra_bed_paise`, `child_rate_paise`, `free_child_age`, `tax_rate_bps`, `sac_code` default `'996311'`, `amenities JSONB`, `is_active`)
  - `hotel_rooms` (`business_id`, `room_type_id`, nullable `space_id`, `room_number`, `room_name`, `floor_label`, `bed_type`, `room_view`, `smoking_allowed`, `operational_status`, `housekeeping_status`, `is_sellable`)
  - `hotel_connected_rooms` (symmetric room-pair links)
  - `hotel_room_blocks` (OOO / maintenance date blocks)
  - `hotel_meal_plans` (`EP`, `CP`, `MAP`, `AP` + adult/child/night pricing)
  - `hotel_rate_plans` (refundable/non-refundable, modifier %, meal plan link, cancellation rule link)
  - `hotel_rate_rules` (date range / specific dates / weekdays, `rule_kind`: `season | adjustment | restriction | long_stay | early_bird | last_minute`, `impact_way`, `impact_type`, `min_los`, `max_los`, `cta`, `ctd`, `stop_sell`, `priority`, `guardrail_min_paise`, `guardrail_max_paise`)
  - `hotel_cancellation_rules` (tiered days-before-check-in brackets)
  - `hotel_addons` (optional add-ons: per-stay / per-night / per-guest, tax bps, SAC)
  - `hotel_guests` (returning profile, VIP flag, nationality, ID type/number, visa/OCI fields for Form C, B2B GSTIN)
  - `hotel_reservations` (`reservation_number`, `business_id`, `room_type_id`, nullable `room_id` for unassigned type bookings, `primary_guest_id`, `check_in_date`, `check_out_date`, `adults`, `children`, `extra_beds`, `rate_plan_id`, `meal_plan_id`, `source`, `ota_ref`, `status`, `booked_check_out_date`, `actual_check_in`, `actual_check_out`, `hold_expires_at`, totals)
  - `hotel_reservation_night_rates` (locked nightly rate + base/extra/meal/discount/tax/CGST/SGST/IGST snapshot)
  - `hotel_reservation_guests` (GRC occupants join table, primary + co-guests + children)
  - `hotel_reservation_addons` (selected add-ons snapshot)
  - `hotel_reservation_audit_logs` (strictly append-only: revoke `UPDATE`, `DELETE`, `TRUNCATE`)
- **Acceptance Criteria:**
  - Migration applies cleanly on fresh & existing DBs; non-overlapping partial unique index prevents double check-in of the same physical room; `space_id` nullable and mutually exclusive with `lodge_rooms`/`dorm_rooms` when set.

#### `M1.2` — Deterministic `HotelPricingService`

- **Depends on:** `M1.1`
- **Scope:**
  - Pure, side-effect-free pricing calculation module in `apps/api/src/hotel/hotel-pricing.service.ts`.
  - Nightly resolution order: base/occupancy rate → season/adjustment rule → long-stay/early-bird/last-minute → guardrail floor/ceiling → rate-plan modifier → meal plan → extra adult/bed/child → voucher/manual discount → tax (India slab `<= threshold` vs `> threshold`, or fixed bps; intra-state CGST+SGST vs inter-state IGST).
  - Restriction validator: `stop_sell`, `CTA`, `CTD`, `min_los`, `max_los`.
  - Cancellation fee preview calculator from `hotel_cancellation_rules`.
  - Exact integer-paise rounding (zero float drift; sum of nightly + tax = total).
- **Acceptance Criteria:**
  - Comprehensive unit tests covering: ₹7,499 vs ₹7,500 vs ₹7,501 GST slab boundary, CGST+SGST odd-paise split, IGST inter-state, fixed mode override, overlapping rules priority, guardrail clamping, multi-night stays crossing seasons, CTA/CTD/LOS rejections, and cancellation brackets.

#### `M1.3` — `HotelModule` Core API

- **Depends on:** `M1.2`
- **Scope:**
  - Register `HotelModule` in [apps/api/src/app.module.ts](../apps/api/src/app.module.ts).
  - Controllers/services with `@RequireAccess('hotel', ...)` and entity-level `businessId` scope checks:
    - Settings & onboarding quick-setup endpoint (creates hotel `business` + `hotel_settings` + starter room type/rooms in one transaction!).
    - Room types, physical rooms (optional `space_id` link/unlink), connecting rooms, OOO blocks.
    - Meal plans, rate plans, rate/restriction rules, cancellation rules, add-ons.
    - Guests CRUD + search + duplicate phone/email hint + ID document linkage (`entity_type = 'hotel_guest_id'` in `DocumentsModule`).
    - Availability query (by room type with overbooking % cap & by physical room), live quote endpoint.
    - Reservations: create (assigned or unassigned room), amend (re-prices & snapshots nights, reason required for sensitive changes), assign/move room, check-in (with GRC occupants), revert check-in (manager + reason), extend/shorten, cancel (policy preview + fee waiver logged), mark no-show.
    - Today summary endpoint (arrivals, departures, in-house, unassigned, OOO, dirty rooms).
  - Regenerate OpenAPI & `@nexestate/api-client`.
- **Acceptance Criteria:**
  - Unit tests cover overlap prevention, overbooking cap enforcement, scope isolation across two businesses, check-in/revert state machine, audit log entries, and OpenAPI sync (`pnpm run check:openapi`).

#### `M1.4` — `apps/pms-web` Hotel Setup UI

- **Depends on:** `M0.2`, `M1.3`
- **Scope:**
  - Zero-property Hotel Onboarding wizard (Hotel name, GSTIN, state, check-in/out times, GST mode, quick-create room types & numbered rooms).
  - Setup tabs inside `apps/pms-web`: Settings, Room Types, Physical Rooms (with optional `space_id` linker when `properties` module enabled), Connected Rooms, OOO Blocks, Meal/Rate Plans, Rate & Restriction Rules, Cancellation Rules, Add-ons.
- **Acceptance Criteria:**
  - Brand-new `hotel_only` user can go from signup to fully configured 20-room hotel in under 3 minutes without seeing any Property/Building/Floor/Space screens.

#### `M1.5` — `apps/pms-web` Front Desk UI (Today, Calendar, Tape Chart, Guests & GRC)

- **Depends on:** `M1.4`
- **Scope:**
  - **Today Desk:** Arrivals, departures, in-house, unassigned arrivals, live room board with housekeeping & occupancy badges, quick walk-in modal.
  - **Calendar (Room-Type View):** Date-range grid showing remaining inventory & nightly rate per room type; click cell to book.
  - **Tape Chart (Physical Room View):** Horizontal timeline of physical rooms × dates with reservation bars, OOO blocks, click to view/move/extend/check-in.
  - **Reservation Drawer & Guided Check-in / GRC:** Multi-guest occupant register, ID capture via `EntityDocumentsModal`, nationality + Form C visa/OCI fields, printable GRC, cancellation preview modal, audit trail tab.
- **Acceptance Criteria:**
  - Full E2E flow passes: signup → setup → live quote → reservation → check-in (GRC + co-guest) → room move → extend → check-out.

---

### Phase 2 — Split/Routed Folios, Corporate AR & Night Audit

#### `M2.1` — Folios, Corporate AR, Cashier & Night Audit Schema Migration

- **Depends on:** `M1.1`
- **Tables (all RLS + `nexestate_app` + integer paise):**
  - `hotel_folios` (`folio_number`, `folio_type` `'guest'|'company'|'group'`, `status` `'open'|'closed'|'void'`, `reservation_id`, `group_booking_id`, `corporate_account_id`, `invoice_number`, `invoice_type` `'proforma'|'tax_invoice'|'credit_note'`, `tax_exempt`, `rounding_paise`)
  - `hotel_folio_charges` (`folio_id`, `source_type` `'room_night'|'addon'|'pos_order'|'laundry'|'minibar'|'no_show_fee'|'cancellation_fee'|'discount'|'manual'`, `sac_code`, `tax_rate_bps`, `taxable_paise`, `cgst_paise`, `sgst_paise`, `igst_paise`, `split_parent_id`, `status`, `void_reason`, `replaces_charge_id`)
  - `hotel_folio_payments` (immutable receipt, `payment_method`, `tds_section`, `tds_paise`, `payment_link_id`, `reversal_*`, `finance_transaction_id`)
  - `hotel_corporate_accounts` (company name, GSTIN, credit limit paise, payment terms days, contact, billing address)
  - `hotel_company_billing_rules` (route charge categories to company vs guest folio, e.g., room → company, F&B/alcohol → guest)
  - `hotel_city_ledger_entries` (AR ledger debits/credits, due date, aging status)
  - `hotel_cashier_sessions` (shift open/close, opening float, denomination counts JSONB mirroring POS shifts, expected vs counted variance)
  - `hotel_night_audit_runs` (`business_id`, `business_date` unique, `mode` `'manual'|'auto'`, `status`, `precheck_json`, `acknowledgements_json`, `report_pack_json`, `completed_at`)
  - `hotel_daily_kpi_snapshots` (unique `(business_id, business_date)`: rooms available/sold/OOO, occupancy bps, room revenue paise, ADR paise, RevPAR paise, F&B/other revenue)
  - Alter `finance_transactions.source_type` `CHECK` constraint & unique index to include `'hotel_payment'`.
- **Acceptance Criteria:**
  - Migration applies cleanly; unique constraints prevent duplicate FY invoice numbers or duplicate Night Audit runs per business date.

#### `M2.2` — Split/Routed Billing, Tax Invoices, TDS & Finance Linkage

- **Depends on:** `M2.1`, `M1.3`
- **Scope:**
  - Automatic folio routing using `hotel_company_billing_rules` on charge posting.
  - Line splitting (by `%` or exact paise with penny-conservation remainder on last split) and bulk line transfer between folios.
  - Immutable payments + auditable reversals posting to `FinanceModule` (`source_type = 'hotel_payment'`), TDS u/s `194C`/`194-I` support.
  - Proforma → Final GST Tax Invoice close (FY-scoped sequential numbering, B2B GSTIN capture), Credit Notes.
  - Corporate City Ledger settlement (AR debit on checkout-to-company, aging buckets, payment allocation).
- **Acceptance Criteria:**
  - Unit tests prove split math conserves exact paise, reversed payments reverse Finance entries, closed invoices refuse direct mutation (must use credit note), and tax invoice sequences stay contiguous per business + FY.

#### `M2.3` — Cashier Shifts & Night Audit Engine (`JobsModule`)

- **Depends on:** `M2.2`
- **Scope:**
  - Cashier shift open, cash movement, denomination count & close report.
  - `nightAuditPrecheck()` returning structured `block | warn | info` checks (open tills, open POS bills, departures due, no-shows, rate variances, credit limit breaches, room discrepancies).
  - `runNightAudit()` (idempotent): posts unposted room nights from locked `hotel_reservation_night_rates`, marks/charges no-shows per policy, snapshots JSON audit pack & `hotel_daily_kpi_snapshots`, rolls `hotel_settings.business_date` forward.
  - Register scheduled auto-run job via `JobsModule` (respects `na_auto_audit_with_blockers`: run-and-report vs hold-and-alert).
- **Acceptance Criteria:**
  - Re-running night audit for the same date never double-posts room nights or no-show fees; blocking check prevents manual close unless supervisor acknowledges with reason.

#### `M2.4` — Folios, City Ledger, Cashier & Night Audit UI + Payment Links & GSTR-1

- **Depends on:** `M2.3`, `M1.5`
- **Scope:**
  - Folio screen inside `apps/pms-web`: tabbed `Guest | Company | Group` folios, post charge/void, split/move modal, record payment + TDS, generate payment link (`PaymentLinksModule`), printable GST Tax Invoice & Proforma.
  - Corporate Accounts & City Ledger work queue (overdue/over-limit filters, aging summary, receive settlement).
  - Cashier Shift modal & Night Audit console (precheck checklist, acknowledge blockers, Close Day button, printable/CSV audit pack).
  - GSTR-1 B2B/B2C export endpoint extending `AccountingModule` / `ExportsModule`.
- **Acceptance Criteria:**
  - End-to-end corporate stay: room auto-routes to Company folio, F&B stays on Guest folio, split a line 50/50, close GST invoice, transfer balance to City Ledger, run Night Audit, export GSTR-1 CSV.

---

### Phase 3 — Housekeeping Mobile (`/hk`), Groups & POS Room-Charge Bridge

#### `M3.1` — Housekeeping Operations API + Mobile `/hk` UI

- **Depends on:** `M1.5`
- **Scope:**
  - Migrations & API for `hotel_housekeeping_tasks` (turn/stayover/deep-clean/inspect, SLA deadline, assignee, photo doc ID), `hotel_room_discrepancies`, `hotel_lost_and_found`, `hotel_shift_handovers`, `hotel_laundry_orders` (posts to folio).
  - Mobile-first `/hk` route in `apps/pms-web`: arrival-prioritized clean queue (rooms with today's incoming arrivals at top), Claim → Start → Done with photo capture (`DocumentsModule`), instant sync to Today Room Board.
- **Acceptance Criteria:**
  - Staff with `hotel_housekeeping` scope can access `/hk`, update room status, attach photos, and cannot modify rates/invoices/payments.

#### `M3.2` — Group Bookings & Room Blocks

- **Depends on:** `M2.2`
- **Scope:**
  - Migrations & API for `hotel_group_bookings` and `hotel_group_room_blocks` (group rate, cutoff date, held vs picked-up count, deposit, shared group folio).
  - UI: group booking dialog, rooming list CSV/manual entry, auto-release unpicked blocks past cutoff, group folio billing.
- **Acceptance Criteria:**
  - Held blocks reduce room-type availability immediately; pickup converts block slots into individual reservations linked to the group folio.

#### `M3.3` — POS Room-Charge Bridge (Hotel & Lodge)

- **Depends on:** `M2.2`
- **Scope:**
  - Migration extending `sales_orders` with nullable `hotel_folio_id` and `hotel_folio_charge_id` (mirroring [061_sales_order_folio_and_payment_correction.sql](../apps/api/migrations/061_sales_order_folio_and_payment_correction.sql)).
  - Update `apps/api/src/pos/` & `apps/pos-web` checkout modal to search in-house Hotel rooms (plus Lodge rooms) and post F&B bills directly onto the open Guest folio (checking `room_charges_allowed` & Night Audit open-POS blocker).
- **Acceptance Criteria:**
  - Cafe order in `apps/pos-web` charged to Hotel Room 204 appears instantly on Room 204's Guest folio with F&B 5% GST and stays linked on void/correction.

---

### Phase 4 — Direct Booking Engine, Self Check-In, Channels & Analytics

#### `M4.1` — Commission-Free Direct Booking Engine (`/book/[slug]`)

- **Depends on:** `M1.2`, `M2.4`
- **Scope:**
  - Public rate-limited endpoints (`@Public()`) keyed by `hotel_settings.booking_slug`: availability search, live quote (reusing `HotelPricingService`), add-ons, instant-book or request-to-book, deposit payment via `PaymentLinksModule`, confirmation email via `NotificationsModule`.
  - Clean mobile-friendly `/book/[slug]` route in `apps/pms-web`.
- **Acceptance Criteria:**
  - Guest can search dates, view live room types + meal plans + cancellation policy, add extras, pay deposit, and land as a confirmed reservation on the hotel's Today Desk.

#### `M4.2` — Guest Pre-Check-In Portal & Form C Export

- **Depends on:** `M1.5`
- **Scope:**
  - Reuse `PortalModule` token links for guest online pre-check-in (ETA, co-guests, nationality, ID photo upload, Form C visa/OCI fields).
  - Printable/exportable Form C foreign national register for India compliance.
- **Acceptance Criteria:**
  - Token-scoped guest link expires cleanly, enforces strict rate limits, never exposes other guests' data, and populates the reservation GRC immediately.

#### `M4.3` — iCal Sync & Channel Manager ARI Outbox

- **Depends on:** `M1.3`
- **Scope:**
  - `hotel_ical_feeds`: export per-room/room-type `.ics` feed + scheduled import parser to block dates from Airbnb/Booking iCal URLs.
  - `hotel_channel_connections`, `hotel_channel_room_mappings`, `hotel_channel_ari_outbox`: event-driven outbox recording **only changed dates/room types** on reservation/rate/restriction/block changes (ready for live adapters in `M5.1`).
- **Acceptance Criteria:**
  - Creating/amending a reservation enqueues only the affected `(room_type_id, date)` deltas in `hotel_channel_ari_outbox` without blocking the booking transaction.

#### `M4.4` — Analytics Dashboards & CSV Booking Imports

- **Depends on:** `M2.3`
- **Scope:**
  - Portfolio & single-property dashboards: Manager Flash, Occupancy %, ADR, RevPAR, revenue by category, booking source mix, cancellation/no-show trends (powered by `hotel_daily_kpi_snapshots`).
  - CSV booking import presets via `ImportsModule` (generic + eZee/Cloudbeds-style preview-before-import).
- **Acceptance Criteria:**
  - Dashboard KPIs reconcile exactly against Night Audit packs and Finance ledger totals.

---

### Phase 5 — Optional Ecosystem Extensions

#### `M5.1` — Live Channel Manager Adapters

- **Depends on:** `M4.3`
- **Scope:** Implement adapter workers against `hotel_channel_ari_outbox` starting with **Channex.io**, then STAAH / AioSell as partner credentials become available.

#### `M5.2` — Governed AI / MCP Front-Desk Assistant

- **Depends on:** `M2.4`, `M3.1`
- **Scope:** Expose read/quote/action tools over a governed MCP layer using the exact same role-checked API write path and audit log. Rule: **no LLM ever computes prices, taxes, deposits, or availability** — always call `HotelPricingService` and respect rate guardrails.

---

## 6. How We Work Milestone by Milestone

1. Mark the active milestone `[~]` in Section 1 before starting edits.
2. Implement strictly within the milestone's scope and out-of-scope guardrails.
3. Run the milestone's acceptance checks plus relevant repo gates:
   - `pnpm run check:pins`
   - `pnpm run generate:openapi && pnpm run check:openapi` (when API changes)
   - Targeted Vitest unit specs (`apps/api`, `apps/pms-web`, `apps/property-web`)
   - `pnpm run lint && pnpm run build` (at phase gates)
   - `pnpm run check:docs` (when docs change)
4. Mark the milestone `[x]` in Section 1 and record the commit/PR reference before moving to the next milestone.
