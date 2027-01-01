# Nexestate --- Product & Engineering Roadmap

> **Status:** Proposed implementation roadmap\
> **Product:** Nexestate --- owner's private property and multi-business
> management system\
> **Primary market:** India\
> **V1 access model:** One owner account; architecture prepared for
> future staff roles\
> **Technology direction:** Modular-monolith Next.js frontend + NestJS
> backend, TypeScript, Supabase/PostgreSQL\
> **Locale defaults:** INR (₹), `Asia/Kolkata`\
> **Last prepared:** 24 November 2026

------------------------------------------------------------------------

## 1. Product vision

Nexestate is the owner's single system of record for a property
containing residential and commercial rentals and, over time,
lodge/guesthouse, dormitory and cafe operations.

The system should first make the physical property understandable and
manageable. It should then add the financial and operational workflows
in a deliberate order. The goal is a dependable owner-operated
application---not a collection of disconnected dashboards.

### Product principles

1.  **Build in roadmap order.** Property foundation → tenants and rent →
    finance → lodge → dormitory → cafe → automation → commercialization.
2.  **One source of truth.** Business data is persisted in PostgreSQL
    and accessed through the backend. Do not use hardcoded figures as
    operational data.
3.  **Modular monolith.** Keep one deployable backend and a clearly
    organized frontend. Use domain modules and explicit boundaries; do
    not introduce microservices.
4.  **Security first.** Every private record belongs to an
    organization/account boundary. V1 has one owner, but data and
    authorization must be ready for staff membership and roles.
5.  **Correct money and time handling.** Store money as integer paise or
    an appropriately constrained decimal---not floating point. Store
    timestamps consistently and present them in `Asia/Kolkata`.
6.  **Traceability.** Important financial and operational changes should
    be attributable and auditable.
7.  **Small, verifiable increments.** Each phase has deliverables and
    acceptance criteria. Do not begin the next major module merely
    because screens exist.

------------------------------------------------------------------------

## 2. Scope and release strategy

### V1: Owner-operated property system

V1 should support:

-   Owner authentication and protected application access.
-   Property, building, floor and space records.
-   Business records and associations to physical spaces.
-   Residential and commercial tenant records.
-   Lease/occupancy details and rent schedules.
-   Rent receipts, outstanding balances and basic arrears visibility.
-   Income and expense records with useful property/business reporting.
-   A real-data dashboard.

### Subsequent operational modules

After the property, tenancy and finance foundations are reliable:

-   Lodge/guesthouse: room inventory, reservations, guest records,
    check-in/out and housekeeping.
-   Dormitory: beds, resident allocations, fee schedules, collections
    and occupancy.
-   Cafe: menu, orders, point of sale, stock and day-end summaries.

### Explicitly out of scope until justified

-   Microservices or distributed event infrastructure.
-   AI assistants, predictive analytics or automated decision-making.
-   Complex payroll, attendance and HR.
-   Full accounting/ERP replacement, statutory filing automation or tax
    advice.
-   Multi-tenant SaaS billing and public self-service onboarding.
-   Native mobile applications.
-   Unrelated CRM, e-commerce or general-purpose project-management
    features.

These can be reconsidered only after actual operating needs are
understood.

------------------------------------------------------------------------

## 3. Architecture

### 3.1 High-level structure

``` text
Owner's browser
    |
    v
Next.js application (TypeScript)
    |  UI, forms, navigation, server/client presentation
    |  Calls authenticated API
    v
NestJS API (TypeScript; modular monolith)
    |
    +-- Auth / identity boundary
    +-- Organizations / memberships
    +-- Properties / buildings / floors / spaces
    +-- Businesses
    +-- Tenants / leases / rent
    +-- Finance
    +-- Lodge
    +-- Dormitory
    +-- Cafe
    +-- Dashboard / reporting
    |
    v
Supabase PostgreSQL
    +-- schema and migrations
    +-- constraints and indexes
    +-- Row Level Security where applicable
    +-- backups and recovery
```

Supabase may provide managed PostgreSQL and authentication services.
Decide and document the exact authentication integration before
implementation. Do not let the browser connect with privileged database
credentials. The NestJS API is the business-rule and authorization
boundary.

### 3.2 Backend module conventions

Use NestJS modules grouped by business domain. A typical module owns:

-   Controller: HTTP routes, request/response mapping and HTTP concerns.
-   DTOs: input validation and explicit API contracts.
-   Service: business rules and orchestration.
-   Persistence/repository layer where it adds clarity: database queries
    and transaction handling.
-   Tests: service and controller/integration coverage.

Keep controllers thin. Do not place business rules in controllers or
frontend components. Avoid a generic abstraction layer before there are
repeated use cases that justify it.

Suggested logical modules (not a claim about existing repository
folders):

``` text
auth
organizations
properties
buildings
floors
spaces
businesses
tenants
leases
rent
finance
lodge
dormitory
cafe
dashboard
audit
```

These are logical boundaries. Closely related entities may initially
live in one NestJS module if that keeps the implementation simpler.
Preserve clear ownership and avoid circular module dependencies.

### 3.3 Frontend conventions

Use Next.js with TypeScript. Organize routes and components by product
area. Keep:

-   Shared application shell and navigation.
-   Domain-specific pages and components.
-   Typed API client/services.
-   Reusable form fields, tables, dialogs and empty/loading/error
    states.
-   Consistent validation and error presentation.

The frontend should not be the authority for permissions, totals, rent
calculations or financial state. It may improve usability, but the
backend must validate and enforce rules.

### 3.4 Database and migrations

-   Treat versioned SQL migrations as the source of truth for schema
    changes.
-   Commit migrations with the code that requires them.
-   Use foreign keys, check constraints, unique constraints and indexes
    intentionally.
-   Prefer additive migrations; document any destructive migration and
    backup requirement.
-   Test migrations against a clean database and an upgraded database.
-   Use transactions for multi-record operations that must succeed or
    fail together.
-   Keep development fixtures separate from real records and label them
    clearly.

Do not assume a particular ORM or query builder is already selected.
Inspect the project and choose one consistent approach that supports
explicit migrations, transactions and type-safe access. Record the
decision in the repository.

### 3.5 Tenant boundary and future roles

Use an organization/account boundary even though V1 is owner-only:

-   `organizations` represents the owner's managed workspace.
-   `organization_members` associates authenticated identities with an
    organization.
-   A membership has a role, initially only `owner`.
-   Organization-owned tables carry `organization_id`.
-   Every API operation resolves the authenticated identity and
    authorized organization from trusted server-side context.
-   Never trust a client-supplied `organization_id` as proof of access.
-   Apply database RLS policies as defence in depth where compatible
    with the selected server connection model.
-   If the NestJS server uses a Supabase service-role key, it bypasses
    RLS; therefore the API must enforce authorization on every request.
    Do not mistake service-role access for tenant isolation.

Future roles may include manager, accountant, property staff, lodge
staff, dormitory staff and cafe staff. Do not build a complex permission
editor in V1. When staff access is introduced, define permissions per
domain/action and test both allowed and denied cases.

------------------------------------------------------------------------

## 4. Core domain model

The following is a starting conceptual model. Refine names,
cardinalities and optional fields after inspecting the repository and
validating real operating needs. It is not a claim that these tables
already exist.

### 4.1 Identity and ownership

**Organization** - `id` - `name` - `default_currency` (initially
`INR`) - `timezone` (initially `Asia/Kolkata`) - timestamps

**OrganizationMember** - `id` - `organization_id` - `user_id` (identity
provider reference) - `role` (V1: `owner`) - status and timestamps

Constraints: unique membership per organization/user; valid role;
membership required for protected operations.

### 4.2 Physical property hierarchy

**Property** - `id`, `organization_id` - name, address fields, notes -
status - timestamps

**Building** - `id`, `organization_id`, `property_id` - name/identifier,
description, status - timestamps

**Floor** - `id`, `organization_id`, `building_id` - name/number, sort
order, status - timestamps

**Space** - `id`, `organization_id`, `floor_id` - identifier/number,
display name - space type (for example: residential unit, shop, room,
bed area, common area, other) - status (for example: available,
occupied, maintenance, inactive) - area and unit if needed - notes -
timestamps

Recommended integrity rules: - A building belongs to a property in the
same organization. - A floor belongs to a building in the same
organization. - A space belongs to a floor in the same organization. -
Space identifiers are unique within the agreed parent scope. - Do not
hard-delete a space with financial or occupancy history; use
status/archive semantics.

### 4.3 Businesses and physical use

**Business** - `id`, `organization_id` - name, business type, status -
contact and notes - timestamps

**BusinessSpaceAssignment** - `id`, `organization_id` - `business_id`,
`space_id` - assignment type/purpose, start date, end date - timestamps

Use an assignment table rather than embedding a single `business_id` in
`spaces`, because a business may occupy multiple spaces and a space may
have different business use over time. Enforce sensible overlap rules in
the service layer. Do not assume every space must belong to a business.

### 4.4 Tenancy and rent (later phase)

Likely concepts:

-   Tenant/person or organization record.
-   Lease/tenancy agreement.
-   Lease-space allocation.
-   Rent charge/schedule.
-   Payment/receipt.
-   Deposit and refund.
-   Adjustment/waiver, with reason and audit history.

Keep tenant identity separate from a lease. A tenant may have multiple
leases over time. Preserve historical terms and payments when a lease
ends or changes.

### 4.5 Finance (later phase)

Start with operational income and expense tracking, not a full
accounting ledger unless requirements demand it.

Likely concepts:

-   Financial account/payment method.
-   Income transaction.
-   Expense transaction.
-   Category.
-   Counterparty.
-   Payment/receipt reference.
-   Allocation to property, business, lease or operational module.
-   Attachment/document reference.
-   Audit history.

Define how transfers, refunds, reversals and corrections work before
relying on reports. Do not silently overwrite posted financial records.

------------------------------------------------------------------------

## 5. Roadmap and phase gates

## Phase 0 --- Repository and technical baseline

**Purpose:** Understand the starting point and make safe implementation
decisions without inventing existing progress.

Tasks: 1. Inspect the repository, current branches, package scripts and
existing implementation. 2. Identify the current Next.js and NestJS
versions and how they run. 3. Inspect Supabase projects, environment
variables and current database state without exposing secrets. 4.
Identify existing authentication and migration tooling. 5. Run existing
lint, typecheck, tests and builds; record actual results. 6.
Decide/document the database access library, migration workflow, API
prefix/versioning and auth integration. 7. Add or verify
environment-variable validation and secret handling.

**Deliverables:** Baseline notes, documented technical decisions,
reproducible local setup.

**Exit criteria:** - A developer can run the existing application using
documented steps. - Existing failures are recorded rather than
misrepresented as new regressions. - No secrets are committed. - The
chosen database/migration/auth approach is documented.

## Phase 1 --- Property foundation (first implementation phase)

**Purpose:** Establish the physical property model and a dashboard
driven by actual database data.

Implementation order: 1. Establish organization and owner membership
boundary. 2. Create migrations for properties, buildings, floors, spaces
and businesses. 3. Add business-space assignments. 4. Add constraints,
indexes and appropriate RLS policies. 5. Implement authenticated NestJS
modules and validated CRUD endpoints. 6. Implement
property/building/floor/space/business screens. 7. Implement dashboard
summary endpoints and UI. 8. Add tests for hierarchy, ownership,
validation and dashboard calculations.

Suggested dashboard information: - Number of properties. - Number of
buildings. - Number of floors. - Total spaces. - Spaces by
status/type. - Number of active businesses.

Only display a metric when it has a defined query and reliable source.
For empty data, show a useful empty state---not invented numbers. Do not
show rent collection, revenue or occupancy performance before those
domains exist.

**Deliverables:** Working physical property hierarchy, business
directory/assignments and real-data owner dashboard.

**Exit criteria:** - Owner can create and edit property → building →
floor → space records through the UI. - Business records can be created
and associated with spaces. - Invalid parent-child relationships are
rejected. - Organization boundary is enforced in backend tests. -
Dashboard values come from database-backed API queries. - Empty states,
loading states and errors are handled. - Migrations apply cleanly to a
new database.

## Phase 2 --- Tenants and rent

**Purpose:** Manage residential and commercial occupants, agreements and
rent collection.

Implementation order: 1. Define tenant/person/company records and
contact details. 2. Define lease lifecycle and lease-space allocations.
3. Support lease dates, rent amount, due day, billing frequency and
deposit. 4. Define rent charges and their generation rules. 5. Record
payments and issue receipts/references. 6. Calculate paid, partially
paid, overdue and outstanding balances. 7. Add arrears and upcoming-due
views. 8. Add lease history and renewal/termination workflows. 9. Add
tests for proration, partial payment, overpayment, late payment,
adjustments and date boundaries.

Important rules: - Store monetary values as integer paise or a
rigorously constrained decimal representation. - Never use JavaScript
floating-point arithmetic for financial calculations. - Define whether
due dates are calendar dates and how month-end dates behave. - A payment
must be allocated to one or more charges or explicitly recorded as
unallocated. - Do not delete receipts or posted payments to correct
mistakes; use reversal/adjustment records with reasons. - Preserve
historical rent terms when a lease changes.

**Deliverables:** Tenant directory, lease management, rent schedules,
payment receipts and arrears reporting.

**Exit criteria:** - A tenant can be linked to one or more spaces
through a lease. - Rent due can be derived reproducibly from lease
terms. - Partial payments and outstanding balances calculate
correctly. - Payment history is immutable or corrected through auditable
reversals. - Lease expiry and overdue views use `Asia/Kolkata`
consistently.

## Phase 3 --- Finance

**Purpose:** Give the owner a dependable view of money flowing through
the property and its businesses.

Implementation order: 1. Define income/expense categories and financial
accounts/payment methods. 2. Record income with date, amount, category,
source and optional property/business/lease link. 3. Record expenses
with date, amount, category, payee and optional allocation. 4. Support
attachments/receipt references. 5. Add correction, reversal and refund
workflows. 6. Build period, property and business summaries. 7.
Reconcile rent receipts with rent payment records so the same money is
not counted twice. 8. Add exports only after report definitions are
stable.

**Deliverables:** Income and expense register, category summaries,
cash-flow views and auditable transaction history.

**Exit criteria:** - Every transaction has amount, currency, date and
category. - Reports have documented inclusion/exclusion rules. - Rent
payments are not double-counted as separate income. - Corrections
preserve an audit trail. - Totals reconcile to the underlying
transaction set.

## Phase 4 --- Lodge / guesthouse

**Purpose:** Operate guest accommodation with reliable room availability
and guest records.

Implementation order: 1. Define room inventory using the existing
property/space foundation. 2. Add room-specific attributes and
sellable/operational status. 3. Add guest profiles and reservation
records. 4. Define reservation states, dates, occupancy and cancellation
rules. 5. Prevent overlapping confirmed bookings for the same room. 6.
Add check-in, check-out and room status changes. 7. Add charges,
payments and folio/receipt linkage to Finance. 8. Add
housekeeping/maintenance status and operational views. 9. Add basic
occupancy and booking reports.

**Deliverables:** Room inventory, reservations, guest records,
check-in/out, charges and housekeeping status.

**Exit criteria:** - A room cannot be double-booked for overlapping
confirmed stays. - Check-in/out transitions are validated. - Guest
charges and payments reconcile with Finance. - Room availability
reflects reservations and maintenance blocks.

Do not build channel-manager integrations or dynamic pricing until
manual operations are stable.

## Phase 5 --- Dormitory

**Purpose:** Manage bed-level allocation, resident stays and fee
collection.

Implementation order: 1. Model dormitory areas/rooms and beds using the
property hierarchy where practical. 2. Define resident profiles and
allocation periods. 3. Prevent overlapping active allocations for the
same bed. 4. Define fee plans, billing periods and deposits. 5. Record
collections and link them to Finance. 6. Add move-in, move-out, transfer
and vacancy workflows. 7. Add occupancy, due-fee and resident-history
views.

**Deliverables:** Bed inventory, resident directory, allocations, fee
schedules and collection tracking.

**Exit criteria:** - A bed cannot have conflicting active allocations. -
Resident transfers preserve history. - Fees and collections reconcile
with Finance. - Vacancy and occupancy reports match active allocations.

## Phase 6 --- Cafe

**Purpose:** Support daily cafe sales and basic stock control.

Implement in controlled increments:

**6A --- Menu and sales** 1. Menu categories and items. 2. Price,
availability and tax configuration as confirmed by the owner/accountant.
3. Order creation and line items. 4. Payment method and receipt. 5.
Void/refund/correction workflow. 6. Daily sales and item summaries.

**6B --- Inventory** 1. Ingredients/items and units of measure. 2. Stock
purchases and adjustments. 3. Recipe/BOM mapping where useful. 4. Stock
deduction rules tied to completed orders. 5. Low-stock and wastage
records. 6. Supplier and purchase history if needed.

**Deliverables:** Menu, POS/order flow, payment records, daily summary
and basic inventory.

**Exit criteria:** - Orders preserve item, quantity and price at time of
sale. - Completed sales and refunds are auditable. - Sales totals
reconcile with payment records. - Stock changes are traceable to
purchases, sales, wastage or adjustments.

Do not add complex procurement, recipe costing or integrations until the
basic sales flow is reliable.

## Phase 7 --- Automation

**Purpose:** Reduce repetitive owner work after the underlying records
and rules are trustworthy.

Candidates: - Rent due and overdue reminders. - Lease expiry
reminders. - Lodge arrival/departure reminders. - Dormitory fee
reminders. - Low-stock alerts for cafe. - Scheduled owner summaries and
exports.

For every automation define: - Trigger and schedule. - Timezone
(`Asia/Kolkata`). - Recipient and channel. - Retry and failure
handling. - Duplicate prevention/idempotency. - Opt-out and manual
override. - Audit/log record.

Start with one high-value reminder at a time. Do not introduce AI as a
prerequisite for ordinary reminders or reports.

**Exit criteria:** Automations are observable, retry safely, avoid
duplicate actions and can be disabled without corrupting core data.

## Phase 8 --- Commercialization (only after internal use)

**Purpose:** Evaluate whether Nexestate is ready to become a product for
other property owners.

Before commercialization: 1. Validate the system through real owner
workflows. 2. Review tenant isolation and security independently. 3.
Define onboarding, organization provisioning and account recovery. 4.
Define subscription, billing and support requirements. 5. Define data
export, retention, deletion and backup policies. 6. Review privacy,
contractual and Indian regulatory obligations with qualified
professionals. 7. Add staff invitations and role-based permissions. 8.
Add operational monitoring, incident response and support tooling. 9.
Test restore procedures and disaster recovery. 10. Decide pricing and
product packaging from actual customer evidence.

**Exit criteria:** A new customer can be provisioned safely, cannot
access another customer's data, can export their records, and has
documented support and recovery paths.

------------------------------------------------------------------------

## 6. Cross-cutting engineering requirements

### Authentication and authorization

-   Require authentication for all private application routes and API
    endpoints.
-   Resolve the user's organization membership server-side.
-   Deny by default.
-   Verify authorization for reads as well as writes.
-   Never expose service-role keys to the browser.
-   Add staff roles only when the staff-access phase is scheduled.
-   Test cross-organization access attempts explicitly.

### Validation and error handling

-   Validate all API inputs with DTOs.
-   Validate enums, lengths, formats, numeric bounds and date ranges.
-   Return consistent, non-sensitive error responses.
-   Do not leak SQL errors, tokens or secrets.
-   Treat frontend validation as usability support, not a security
    boundary.

### Money and dates

-   Currency default: INR.
-   Display amounts with Indian number formatting where appropriate.
-   Use integer paise or exact decimal arithmetic for stored/calculated
    money.
-   Persist event timestamps consistently (normally UTC) and display in
    `Asia/Kolkata`.
-   Keep date-only concepts (lease start date, due date, stay date)
    distinct from timestamps.
-   Test month-end, leap-year and timezone boundaries.

### Auditability

At minimum, track who and when for important records. For financial and
operational events, retain before/after or event history as appropriate.
Do not make audit records editable through ordinary CRUD endpoints.

### Observability and reliability

-   Structured server logs with request correlation.
-   Do not log passwords, tokens, payment secrets or unnecessary
    personal data.
-   Health/readiness checks.
-   Error reporting appropriate to deployment.
-   Database backup schedule and documented restore test.
-   Safe handling of failed migrations and deployments.

### Accessibility and usability

-   Forms have labels and actionable validation messages.
-   Tables and actions work at the expected desktop and mobile widths.
-   Destructive actions require confirmation.
-   Long lists have search/filter/pagination when needed.
-   Empty states explain the next useful action.

------------------------------------------------------------------------

## 7. Testing strategy

Testing should grow with each phase rather than being postponed until
the end.

### Unit tests

-   Domain calculations and validation.
-   Rent charge generation and allocation.
-   Booking overlap checks.
-   Bed allocation overlap checks.
-   Financial totals and reversals.

### Integration tests

-   NestJS service/controller behavior with a test database.
-   Migrations and constraints.
-   Transactions and rollback behavior.
-   Authentication and organization authorization.
-   Dashboard queries against known database fixtures.

### End-to-end tests

Prioritize critical owner journeys: 1. Sign in. 2. Create property,
building, floor and space. 3. Create a business and assign a space. 4.
View the dashboard and verify counts. 5. Add tenant, create lease and
record rent payment. 6. Record an expense and verify finance summary. 7.
Create lodge booking and check in/out. 8. Allocate and move a dormitory
resident. 9. Create cafe order and verify sales/payment totals.

Use clearly labelled synthetic test data in automated tests. Never mix
test fixtures with live owner data.

### Minimum release gate

Do not release a phase if: - Typecheck/build fails. - Critical tests
fail. - Tenant isolation tests fail. - A migration cannot be
applied/recovered as documented. - Financial totals do not reconcile. -
A dashboard presents mock data as live data.

------------------------------------------------------------------------

## 8. Practical delivery workflow

### Cross-Repo CI Gates & Hygiene *(2026-12-29)*

- [x] **Capability evidence drift guard** (`scripts/check-doc-capabilities.mjs` + `docs/capability-evidence.json`, wired into `pnpm check:docs` and `.github/workflows/ci.yml` `docs` job).
- [x] **Markdown link & conflict-marker guard** (`scripts/check-doc-links.mjs`) and **strict dependency pinning guard** (`scripts/check-pinned-deps.mjs`) in `docs` job.
- [x] **POS Web CI parity**: Added `pos-web` lint, Vitest unit tests, and Next.js production build alongside `property-web` in `.github/workflows/ci.yml` `web` job.
- [x] **API coverage ratchet gate**: Added `scripts/coverage-thresholds.mjs` + `scripts/check-coverage.mjs` (`lines: 53`, `statements: 52`, `functions: 50`, `branches: 40`, calibrated below 2026-12-29 baseline `55.00% / 54.37% / 52.24% / 42.67%`), `pnpm coverage:check`, artifact upload, and sticky PR comment in `.github/workflows/ci.yml` `coverage` job.
- [x] **Dependabot coverage & label sync**: Added `/apps/pos-web` Docker updates to `.github/dependabot.yml`, kept `.github/workflows/sync-labels.yml` active, and added `issues: write` to `.github/workflows/dependabot-automation.yml`.
- [ ] **Dependabot Auto-Merge (intentionally disabled/commented out)**: Kept commented out in `.github/workflows/dependabot-automation.yml` because CI checks alone cannot guarantee dependency upgrades will not introduce subtle behavioral regressions.

### Review follow-ups: CI a11y and coverage gate *(2027-01-01)*

- [x] **Dependabot Docker directories are valid**: `/apps/api`, `/apps/property-web`, and `/apps/pos-web` are correct; no action needed.
- [x] **Verify the coverage thresholds are intentional**: `scripts/coverage-thresholds.mjs` uses 70% for lines, statements, functions, and branches (raised from 64/63/59/51); the earlier 40–53% figures are stale.
- [x] **Verify coverage paths and reporters match CI**: reproduced the exact `ci.yml` command locally (147 files / 1034 tests pass; 85.47% lines, 84.52% statements, 84.81% functions, 70.23% branches); `apps/api/coverage/coverage-summary.json` is generated and `scripts/check-coverage.mjs` plus the PR comment read the same paths. The current workflow uses `actions/github-script`, not `@vercel/ncc`.
- [ ] **Document the 70% floors as deliberate ratchets** and decide the branch-margin policy: branches are 70.23% against a 70% floor, so either add branch tests or lower the branch floor to 68–69. Update the threshold comment/README/ADR accordingly.
- [ ] **Make coverage output paths deterministic** — set explicit `coverage.reportsDirectory`/reporters in `apps/api/vitest.config.ts` (or pass `--coverage.dir=apps/api/coverage` in CI) so the JSON/Markdown paths no longer depend on runner/package defaults.
- [ ] **Remove/verify any stale `@vercel/ncc` references** in workflows or docs; keep `pull-requests: write`, and document the fork-PR comment limitation.
- [ ] **Harden coverage PR feedback** — write the summary to `$GITHUB_STEP_SUMMARY`, add failure annotations naming the metric, and confirm upload/comment steps still run with `if: always()` while the gate fails the job.
- [ ] **Prove the gate catches regressions** — temporarily lower a threshold or remove a spec, confirm CI fails and the PR comment shows the failing metric, then restore; add the coverage job to branch protection.
- [ ] **Add a Playwright/a11y CI job** — in `.github/workflows/ci.yml`: checkout, pnpm/Node 22, frozen install, `playwright install --with-deps chromium`, run `pnpm --filter property-web run test:e2e`, upload `test-results/` and `playwright-report/` on failure, and make the job a required check after green. Keep it separate from the fast `web` job; optionally limit it to pull_request.
- [ ] **Fix the root `test:e2e` script** — make root `test:e2e` run the property-web Playwright suite (or add `test:e2e:a11y`) and rename the API's Vitest integration script (e.g. `test:integration`) so commands match what they run.
- [ ] **Expand the a11y spec beyond `/login`** — cover representative public/authenticated pages, forms/validation, tables/filters, modals/dialogs, menus, and error/loading states; use a seeded Supabase test account or mocked auth for authenticated routes; keep failing on serious/critical WCAG A/AA violations and allowlist exclusions with justification.
- [ ] **Add a no-op guard to the a11y job** — ensure at least one test actually runs (JUnit/report assertion or `playwright test --list` plus the suite) so config changes cannot silently skip the suite.
- [ ] **Document and verify the a11y job** — add local/CI instructions (`playwright install --with-deps chromium`, `pnpm --filter property-web run test:e2e`), confirm env needs, run once on a test PR, and add it to branch protection.
- [ ] **Consider web coverage gating later** — if coverage should apply beyond the API, add separate thresholds/jobs for `property-web`/`pos-web`; current scope is API-only.

For each feature:

1.  **Inspect:** Check existing code and schema before editing.
2.  **Define:** Write the user outcome, domain rules and acceptance
    criteria.
3.  **Model:** Update schema and migration first where persistence is
    required.
4.  **Implement backend:** DTOs, authorization, service logic,
    transaction handling and tests.
5.  **Implement frontend:** API integration, forms, list/detail views
    and states.
6.  **Verify:** Run formatting, lint, typecheck, tests and build.
7.  **Review:** Check authorization, data integrity, error paths and
    usability.
8.  **Document:** Update setup, API/domain notes and known limitations.

Keep work small enough to review and test. Avoid broad refactors during
a feature unless a real dependency requires them.

### Suggested issue template

``` text
Title:
Phase:
User outcome:
Scope:
Out of scope:
Domain rules:
Database/migration impact:
API/DTO impact:
Authorization requirements:
UI impact:
Acceptance criteria:
Tests:
Risks/dependencies:
```

### Definition of done for a feature

-   The behavior matches written acceptance criteria.
-   Database changes are versioned and reproducible.
-   DTO validation and authorization are enforced server-side.
-   Loading, empty, success and error states are handled.
-   Tests cover important success and failure paths.
-   No mock values are presented as real operational data.
-   Documentation is updated where behavior or setup changed.

------------------------------------------------------------------------

## 9. Suggested initial build sequence

Start with this sequence and do not skip ahead:

1.  Inspect the actual repository and record its current state.
2.  Confirm the authentication and database access approach.
3.  Establish organization and owner membership foundations.
4.  Implement property/building/floor/space/business schema and
    migrations.
5.  Implement secure NestJS CRUD APIs.
6.  Build the property hierarchy UI.
7.  Build business records and space assignments.
8.  Build the dashboard using database-backed queries.
9.  Test migration, hierarchy integrity and organization isolation.
10. Use the system with real property records and refine the model
    before starting tenants and rent.

**First milestone:** An owner can sign in, register the physical
property structure, associate businesses with spaces and see accurate
database-backed summary information.

------------------------------------------------------------------------

## 10. Project decisions to confirm during repository inspection

These are intentionally left open rather than being invented:

-   Existing repository layout and package manager.
-   Existing Next.js and NestJS versions.
-   ORM/query library and migration tooling.
-   Supabase Auth versus another established identity provider.
-   Whether the app is already deployed and where.
-   Exact property/address fields needed for the owner's sites.
-   Whether a space can be subdivided or shared.
-   Whether business-space assignments can overlap.
-   Required receipt format and document storage.
-   Tax/GST treatment for each business, to be confirmed with the
    owner's accountant.
-   Backup and restore arrangements.

Record each confirmed decision in the repository (for example, an
architecture decision record) so implementation does not repeatedly
revisit it.

------------------------------------------------------------------------

## 11. Roadmap change control

The roadmap order is intentional. A phase may be adjusted only when:

-   A verified technical or operational dependency requires it;
-   A security or data-integrity issue must be resolved first; or
-   Actual owner usage reveals a necessary correction to the domain
    model.

When scope changes, record the reason, impact and revised acceptance
criteria. Do not treat a partially built module as complete. Do not add
automation or commercialization work ahead of reliable core workflows.

**Guiding rule:** Build a trustworthy property system first; add
financial and operational complexity only when the underlying records,
permissions and workflows are dependable.
