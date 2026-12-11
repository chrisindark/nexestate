# SaaS & Platform Ideas Backlog

> **Purpose:** Prioritized SaaS commercialization and product-readiness backlog for Nexestate.  
> **Last Updated:** 2026-12-04  
> **Related Roadmap Section:** [roadmap.md — Phase 8: Commercialization](../roadmap.md#phase-8-----commercialization-only-after-internal-use)

## Status Legend
- `[x] Done` — Implemented and merged in the repository.
- `[~] Partial` — Core foundation implemented; remaining SaaS scope noted below.
- `[ ] Not Started` — Queued for future pickup.

---

## Quick Priority & Status Index

| Priority | Status | Item | Existing Repo Anchor / Notes |
| --- | --- | --- | --- |
| **Shipped** | `[x] Done` | Vouch-Only Signup Approval & Superadmin Accept/Revoke | `apps/api/src/platform-access/`, `015_account_approvals.sql`, `/admin/accounts` |
| **Shipped** | `[x] Done` | Two-Factor Authentication (TOTP + Backup Codes + Forced Nudge) | `apps/api/src/two-factor/`, `016_two_factor_totp.sql`, `/settings/two-factor` |
| **Shipped** | `[x] Done` | Passwordless Scoped User Impersonation (Audited) | `apps/api/src/impersonation/`, `018_impersonation_sessions.sql`, `/admin/accounts` |
| **Shipped** | `[x] Done` | Global API Rate Limiting (`ThrottlerGuard`) | `apps/api/src/common/throttle/throttle.guard.ts` |
| **P0** | `[~] Partial` | Sentry Error Tracking & Full-Stack Observability | Correlated logging, filters and SDK wiring shipped; alerts/source maps pending |
| **P0** | `[~] Partial` | Legal & Compliance Pages (Terms, Privacy, Refunds) | Draft public pages with TODO placeholders shipped; legal details/review pending |
| **P0** | `[x] Done` | Per-Org Usage Quotas & Tier Resource Limits | `apps/api/src/quotas/`, `021_organization_plan_quotas.sql`; storage MB enforced with Document Vault (P2.4) |
| **P0** | `[~] Partial` | Transactional Email & In-App Customer Support Tickets | Auth/invite resends shipped (`318cd00`); mail module & Support tickets pending |
| **P1** | `[ ] Not Started` | SaaS Billing, Subscriptions & Owner/Co-Owner Paywall Bypass | Core monetization & complimentary override |
| **P1** | `[ ] Not Started` | Portfolio Hard Delete with Downloadable Posterity Backup | Pre-delete export archive + irreversible purge |
| **P1** | `[ ] Not Started` | Bulk CSV / Excel Onboarding Importer | Reduces switching friction from spreadsheets/Tally |
| **P1** | `[~] Partial` | Superadmin Platform Health, Usage & MRR Dashboard | `/admin` overview shipped (022+023 policies); MRR/trial conversion await P1.1 billing data |
| **P1** | `[ ] Not Started` | Resettable Demo Portfolio & Guided Onboarding Checklist | Improves trial activation & self-serve onboarding |
| **P2** | `[ ] Not Started` | User-Facing Audit Log Viewer | Surfaces immutable activity history in `/settings` |
| **P2** | `[ ] Not Started` | Active Sessions & "Sign Out All Devices" | Pairs with `two-factor` account security |
| **P2** | `[ ] Not Started` | Automated Tenant & Guest Notifications (WhatsApp + Email) | Rent reminders, receipts, lease expiry, lodge confirmations |
| **P2** | `[ ] Not Started` | Document Vault (KYC, Leases, Lodge IDs, Expense Bills) | Supabase Storage scoped by `organization_id` + quota |
| **P2** | `[~] Partial` | GST & Accountant Export Pack | POS B2C GST shipped (`017_gst_tax_invoices.sql`); lease/lodge GST & CA exports pending |
| **P2** | `[ ] Not Started` | Tenant / Guest Payment Collection Links (UPI / Gateway) | Customers collect rent/advance payments with auto-reconciliation |
| **P2** | `[ ] Not Started` | Tenant & Guest Self-Service Portal (Magic-Link) | Zero-seat receipt download, lease summary & issue reporting |
| **P3** | `[ ] Not Started` | Maintenance & Housekeeping Tickets (Linked to Expenses) | Track repairs/cleaning and post costs to P&L |
| **P3** | `[ ] Not Started` | Utility Sub-Metering (Electricity / Water) | Meter readings & auto-billed monthly utility charges |
| **P3** | `[ ] Not Started` | Scheduled Automated Owner Digest Reports | Weekly/monthly email summary of collections & occupancy |
| **P3** | `[ ] Not Started` | Org-Level Currency & Timezone Settings | Configurable beyond `INR` / `Asia/Kolkata` for global expansion |
| **P3** | `[ ] Not Started` | Phone / SMS OTP 2FA Evaluation | Optional follow-up to TOTP only if a viable free/low-cost provider exists |

---

## Shipped Foundations (Done)

### [x] S1. Vouch-Only Signup Approval & Superadmin Accept / Revoke Gate
- **Implemented:** `apps/api/migrations/015_account_approvals.sql`, `apps/api/src/platform-access/`, `PlatformAdminGuard`, `/admin/accounts`, and `/pending-approval`.
- **What's Live:** Blocks unapproved signups from auto-provisioning organizations and gives superadmins accept/revoke controls (compatible with org invitations).
- **Future Tie-In:** Connects directly with **P1 Billing** (assigning `billing_exempt` / trial on approval) and **P0 Transactional Email** (approval/revocation emails).

### [x] S2. Two-Factor Authentication (TOTP + Backup Codes)
- **Implemented:** `apps/api/migrations/016_two_factor_totp.sql`, `apps/api/src/two-factor/`, `TwoFactorGuard`, `/settings/two-factor`, `/two-factor` challenge, and forced enrollment nudge (`TwoFactorNudge`).
- **What's Live:** Free, carrier-independent TOTP authenticator enrollment, verification, and exportable backup codes.
- **Future Tie-In:** Can be required as a step-up challenge before **P1 Portfolio Hard Delete** or **P1 Billing** ownership changes. (Optional SMS OTP deferred to **P3**.)

### [x] S3. Passwordless Scoped User Impersonation ("Login As User")
- **Implemented:** `apps/api/migrations/018_impersonation_sessions.sql`, `apps/api/src/impersonation/`, `packages/auth/src/impersonation.tsx`, integrated with `SupabaseAuthGuard`, `TwoFactorGuard`, and `/admin/accounts`.
- **What's Live:** Audited, time-bounded platform-admin impersonation across roles for reproducing customer issues without passwords.
- **Future Tie-In:** Pairs with **P0 In-App Customer Support Tickets** (linking an impersonation reason directly to a ticket ID and optional customer consent toggle).

### [x] S4. Global API Rate Limiting
- **Implemented:** `apps/api/src/common/throttle/throttle.guard.ts` registered globally via `APP_GUARD` in `apps/api/src/app.module.ts`.
- **What's Live:** ESM-compatible request throttling protecting the NestJS API on Vercel/Node.

---

## P0 — Pre-Launch Guardrails & Observability (Before Inviting External Users)

### [~] P0.1. Sentry Error Tracking & Full-Stack Observability
**Current State:** Correlated request & auth event logging, filters and `WebDiagnosticsSection` shipped (`ecfd81b`). Sentry SDKs are wired in both apps: API 5xx capture plus service-level capture for locally handled failures, shared API-client capture for browser/server request failures, and browser, server, edge and error-boundary capture in the web app. Reporting is DSN-gated, PII collection is disabled, error events sample at `1.0` by default, traces at `0.1`, and versions are pinned. Alert configuration and source maps remain.
- **Remaining Scope:**
  - **Provider & Alerts:** Choose Sentry SaaS or self-hosted, set `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`, and configure alert channels in Sentry (email/Slack/Discord). No DSNs or tokens are committed.
  - **Source Maps:** Add private source-map upload in CI (requires `SENTRY_AUTH_TOKEN` and `org`/`project` config).
  - **Environments:** Set `SENTRY_ENVIRONMENT` for `staging`/`production` if Vercel auto-detection is insufficient. Session Replay stays disabled by default for privacy.
- **Decisions to Confirm:** Provider tier, alert channels, and whether Session Replay should ever be enabled.

### [~] P0.2. Legal & Compliance Pages (`(marketing)` & `(auth)`)
**Goal:** Publish legal pages required for SaaS trust and payment-gateway (Razorpay/Stripe) onboarding approval.
- **Current State:** Draft routes `/terms`, `/privacy`, `/refunds` and `/security` exist with a shared `LegalPage`, a `LegalLinks` component in the marketing and app footers, and links on signup. Every unresolved legal fact is a clearly marked `[TODO: ...]` placeholder centralized in `src/lib/legal.ts`; each page carries a draft notice.
- **Remaining Scope:**
  - Replace every placeholder (entity name/address, jurisdiction, grievance officer/email, support email, effective/last-updated dates, refund window, payment provider, retention periods).
  - Have the completed policies reviewed by qualified counsel before publishing them to customers or submitting them for payment-gateway approval.
  - Add links to checkout/billing screens when those screens exist (P1 Billing).
- **Decisions to Confirm:** Jurisdiction/entity details (India business entity, grievance officer contact, refund window policy).

### [x] P0.3. Per-Organization Usage Quotas & Tier Resource Limits
**Goal:** Prevent any single workspace from exhausting shared PostgreSQL rows or Supabase Storage before/after billing launches.
- **Implemented:** `apps/api/migrations/021_organization_plan_quotas.sql`, `apps/api/src/quotas/` (limits in `quota.constants.ts`), `GET /organizations/current/usage`, usage meters in `/settings` (`UsageQuotasSection`). Enforced with hard-block `403 QUOTA_EXCEEDED` (structured `code/resource/limit/used/plan`) on property create, space create, invitation create (pending invites reserve seats) + accept, member reactivation, and POS checkout (Asia/Kolkata calendar month); each check runs inside the caller's tenant transaction under a per-org advisory lock.
- **Decisions (confirmed 2026-12-11):** Tiers — free: 1 property / 10 spaces / 1 seat / 100 POS-mo / 100 MB · starter: 3 / 50 / 3 / 1000 / 1 GB · pro: unlimited properties, spaces, POS / 25 seats / 10 GB. `billing_exempt` orgs are unlimited (server-only flag); all orgs existing at migration time were grandfathered exempt, new orgs default to free.
- **Remaining:** Storage MB limits are recorded and displayed but only tracked/enforced once the Document Vault (P2.4) exists; tier changes become self-serve with P1 billing (plan upgrades will be a server-side `organizations.plan` update behind the entitlement guard).

### [~] P0.4. Transactional Email Support & In-App Customer Support Tickets
**Current State:** Supabase Auth handles password reset/confirmation/invite resends (`318cd00`, `2fbf0c7`), and `/help` is currently a static glossary/guide. Dedicated app-mail delivery and customer support ticketing are not yet built.
- **Remaining Scope:**
  - **Transactional Mail Module:** Configure Resend / Postmark / Amazon SES / Brevo with SPF, DKIM, and DMARC, plus custom SMTP for Supabase Auth and an `apps/api` mail module for app notifications (security changes, approval emails, billing receipts, alerts).
  - **In-App Support Ticket Submission:** Add a Support form (in `/help` or `/support`) that saves tickets to a `support_tickets` table, auto-attaches safe diagnostics (`organization_id`, `user_id`, route, app version, correlation ID), emails the support inbox (`Reply-To` customer), and links cleanly with **S3 Impersonation**.
- **Decisions to Confirm:** Email provider choice; whether tickets include screenshot upload; optional customer toggle ("Grant temporary support access for this ticket").

---

## P1 — Monetization, Data Lifecycle & Launch Readiness

### [ ] P1.1. SaaS Billing, Subscriptions & Owner/Co-Owner Paywall Bypass
**Goal:** Put Nexestate behind a paid subscription paywall while preserving complimentary, unrestricted access for the founder and designated co-owners.
- **Scope:**
  - **Server-Side Paywall:** NestJS entitlement guard/service as the authoritative boundary (`trialing`, `active`, `past_due`, `canceled`, `paused`), with idempotent webhook sync and `apps/property-web` upgrade/billing UI.
  - **Owner & Co-Owner Paywall Bypass:** Server-enforced `billing_exempt` / `complimentary` flag (at organization and/or internal allowlist level) checked before external subscription checks, never mutable from client signup flows. Co-owners in exempt orgs inherit full access automatically.
  - **Money & Tax:** Store amounts as integer paise (`INR`) and handle GST invoice fields if billing Indian customers.
- **Decisions to Confirm:** Payment provider (Razorpay vs. Stripe vs. Lemon Squeezy/Paddle); pricing model (flat per-org vs. tiered by properties/units vs. per-seat); grace-period read-only mode on expired subscriptions.

### [ ] P1.2. Portfolio Hard Delete with Downloadable Posterity Backup
**Goal:** Allow an organization owner to permanently purge their portfolio after generating and downloading a complete backup archive.
- **Scope:**
  - **Pre-Delete Export:** Generate a `.zip` archive (JSON + CSV tables for properties, buildings, floors, spaces, businesses, tenants, leases, rent, finance, lodge, dormitory, POS, and audit logs, plus uploaded files) strictly scoped to `organization_id`.
  - **Irreversible Purge:** Require step-up 2FA + typed confirmation + backup download acknowledgement; delete all org-scoped DB rows in a transaction, purge Storage objects, cancel any active SaaS subscription, and retain only minimal legal/tax billing records if required.
- **Decisions to Confirm:** Sync download vs. async background job with signed URL; whether to also delete the Supabase Auth user if they have no other organizations.

### [ ] P1.3. Bulk CSV / Excel Onboarding Importer
**Goal:** Remove onboarding friction for owners migrating from spreadsheets, Tally, or legacy property registers.
- **Scope:**
  - Guided import flow with downloadable CSV/XLSX templates, dry-run validation preview, row-level error reporting, and transactional batch insert for properties/spaces, tenants, active leases, and POS products.
- **Decisions to Confirm:** Initial entity priority (Properties/Spaces + Tenants/Leases + POS catalog first).

### [~] P1.4. Superadmin Platform Health, Usage & MRR Dashboard
**Goal:** Give the founder operational visibility across all tenant organizations inside `/admin`.
- **Shipped (2026-12-11):** `/admin` hub (superadmin-only nav entry points: desktop header + mobile More menu), `/admin/accounts` approvals/view-as (pre-existing), and `/admin/organizations` quota console — searchable/paginated org list with plan tier + billing-exempt management, live usage counts, and last-activity timestamps (`GET/PATCH /admin/organizations`, migration `022_platform_admin_org_policies.sql`). Advancing P0.3 plan changes no longer requires direct DB edits.
- **Shipped (2026-12-11, overview):** `GET /admin/overview` platform aggregates on the hub — org totals by plan/exempt + created-last-30d, signup funnel (pending/approved/revoked), platform totals (properties, spaces, active seats, POS orders this month, database size), module adoption (orgs with tenants/reservations/allocations/orders), and quota-risk orgs per resource (migration `023_platform_admin_adoption_policies.sql`). Real-time queries; no cached snapshots needed at current scale.
- **Remaining Scope:** MRR and trial-conversion summary — no billing/subscription data source exists until P1.1 ships, so the dashboard shows plan mix + approval funnel instead of invented revenue. Revisit when P1.1 lands.
- **Decisions to Confirm:** Which metrics need real-time queries vs. cached daily snapshots.

### [ ] P1.5. Resettable Demo Portfolio & Guided Onboarding Checklist
**Goal:** Help new trial signups experience Dashboard, Rentals, Lodge, Dormitory, and POS value within 2 minutes.
- **Scope:**
  - One-click "Load Sample Portfolio" (clearly tagged/resettable) or sandbox preview, plus an in-app setup checklist and "What's New" changelog indicator.
- **Decisions to Confirm:** Separate demo org vs. tagged sample records inside the user's trial org.

---

## P2 — Trust, Governance & Customer Retention Multipliers

### [ ] P2.1. User-Facing Audit Log Viewer
**Goal:** Build owner confidence when delegating operations to managers, accountants, and cashiers.
- **Scope:**
  - Record and surface an immutable, filterable Activity & Audit Log in `/settings` (rent payment edits, POS voids/refunds, lease changes, member/scope changes, data exports, impersonation events).

### [ ] P2.2. Active Sessions & "Sign Out All Devices"
**Goal:** Let users view active sessions and revoke compromised or forgotten devices.
- **Scope:**
  - Session list & "Revoke other sessions" action in `/settings/two-factor` or security settings using Supabase Auth session management.

### [ ] P2.3. Automated Tenant & Guest Notifications (WhatsApp + Email)
**Goal:** Improve rent collection speed and guest professionalism.
- **Scope:**
  - Automated/scheduled triggers for rent due reminders, overdue nudges, PDF rent receipts, lease expiry alerts, and lodge/dormitory booking confirmations.
  - Phased rollout: Email + one-click pre-filled WhatsApp (`wa.me`) links first, followed by WhatsApp Business API integration.

### [ ] P2.4. Document Vault (KYC, Signed Leases, Lodge Guest IDs & Bills)
**Goal:** Centralize physical-world paperwork alongside Nexestate records.
- **Scope:**
  - Private Supabase Storage buckets partitioned by `organization_id` with signed URLs for tenant KYC docs, signed lease PDFs, lodge guest IDs (supporting police/Form-C register exports), and expense receipts—enforced against **P0.3** storage quotas.

### [~] P2.5. GST & Accountant Export Pack
**Current State:** B2C GST-compliant tax invoices for POS are shipped (`4e55ac4` / `017_gst_tax_invoices.sql`).
- **Remaining Scope:**
  - Extend GST invoicing (CGST/SGST/IGST, HSN/SAC codes) to commercial leases and lodge/dormitory stays, add TDS tracking on commercial rent, and provide one-click CA/Tally-ready export packs (GSTR-1 summary + ledger CSV/XLSX).

### [ ] P2.6. Tenant / Guest Payment Collection Links (UPI / Payment Gateway)
**Goal:** Let Nexestate customers collect rent and booking advances directly from their tenants/guests with automatic ledger reconciliation.
- **Scope:**
  - Generate UPI QR / Razorpay / Cashfree payment links per rent bill or stay folio; webhook updates payment status and posts into `rent` and `finance` automatically.

### [ ] P2.7. Tenant & Guest Self-Service Portal (Magic-Link)
**Goal:** Reduce owner/staff support overhead without requiring paid workspace seats for tenants.
- **Scope:**
  - Lightweight magic-link portal where tenants can view active lease details, check payment history, download GST/rent receipts, and submit maintenance requests.

---

## P3 — Operational Differentiators & Higher-Tier Upsells

### [ ] P3.1. Maintenance & Housekeeping Tickets
- Track unit/room repair requests, room-cleaning status, vendor assignment, and post repair costs directly into `expenses` for accurate per-property P&L.

### [ ] P3.2. Utility Sub-Metering (Electricity / Water)
- Capture opening/closing meter readings per space, room, or dormitory bed and auto-calculate monthly utility charges onto rent or stay bills.

### [ ] P3.3. Scheduled Automated Owner Digest Reports
- Weekly/monthly email summary with total collections, pending dues, occupancy %, POS/cafe revenue, and top expenses.

### [ ] P3.4. Organization-Level Currency & Timezone Settings
- Move `INR` and `Asia/Kolkata` from hardcoded defaults into per-organization configuration to support international property owners later.

### [ ] P3.5. Phone / SMS OTP 2FA Evaluation
- Re-evaluate SMS OTP as a secondary 2FA option only if a viable zero/low-cost provider (accounting for Indian DLT rules and per-SMS cost) is justified beyond **S2 TOTP**.
