# SaaS & Platform Ideas Backlog

> **Purpose:** Prioritized SaaS commercialization and product-readiness backlog for Nexestate.  
> **Last Updated:** 2026-12-24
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
| **P0** | `[x] Done` | Sentry Error Tracking & Full-Stack Observability | SDKs + DSNs live for API, property-web, pos-web; Vercel release/auth/env vars + new-issue & regression email alerts configured (2026-12-24); web source maps uploaded (`docs/observability.md`) |
| **P0** | `[~] Partial` | Legal & Compliance Pages (Terms, Privacy, Refunds) | Free-beta `/terms`, `/privacy`, `/refunds`, `/security` published with real entity/contact details, beta terms and retention schedule (2026-12-24); qualified-counsel review + paid-plan/payment terms remain post-beta |
| **P0** | `[~] Partial` | Per-Org Usage Quotas & Tier Resource Limits | `apps/api/src/quotas/`, `021_organization_plan_quotas.sql`; properties/spaces/seats/POS/`storageMb` enforced live (with `040_document_vault.sql`); self-serve plan changes await P1 billing |
| **P0** | `[~] Partial` | Transactional Email & In-App Customer Support Tickets | Mail module shipped (`apps/api/src/mail/`, Brevo HTTP API + Supabase Auth SMTP, both delivery-verified 2026-12-14, `docs/mail-setup.md`); support tickets shipped (`apps/api/src/support/`, `024_support_tickets.sql`, `/help` form + `/admin/support` triage) |
| **P0** | `[x] Done` | Automated Local Backups, PITR Decision & Restore Drills | Free-beta backups complete: launchd 6-hourly dump + Auth export, checksums, restore drill passed 2026-12-11; encrypted nightly GitHub artifact verified green through 2026-12-24 (latest run downloaded/decrypted/checksummed); RPO 6h / RTO documented; PITR is a post-beta paid-launch gate (`docs/backups.md`) |
| **P0** | `[x] Done` | Uptime / Health Alerting | UptimeRobot monitors live for web, POS web (`nexestate-pos-web.vercel.app`, added 2026-12-24), and API health, 5-min interval + email alerts (`docs/observability.md`) |
| **P1** | `[~] Partial` | SaaS Billing, Subscriptions & Owner/Co-Owner Paywall Bypass | Dual-entitlement prep shipped (`027_dual_product_plans.sql`: `property_plan` + `pos_plan`, `limitsForDualPlans` enforcement, `canUseProduct` stub, admin console dual selects); full billing/webhooks await founder provider/pricing/legal decisions |
| **P1** | `[x] Done` | Self-Serve Data Export (Async) & Owner Self-Serve Hard Delete | `026_organization_exports.sql` + `048_async_exports_and_owner_purge.sql`, `apps/api/src/exports/` (async `202` + `POST /export/:id/process` + `export-jobs` worker + 60+ tables excl. PIN hashes), `POST /organizations/current/purge` (primary owner + TOTP step-up + backup ack + typed name + Storage cleanup) |
| **P1** | `[x] Done` | Bulk CSV / Excel Onboarding Importer | `apps/api/src/imports/` (`GET /imports/templates`, `GET /imports/templates/:entityType`, `POST /imports/execute`), zero-dep CSV/XLSX parser/writer (`apps/api/src/common/xlsx.util.ts`), `/import` guided wizard (`properties -> buildings -> spaces -> tenants -> leases -> products`) |
| **P1** | `[~] Partial` | Superadmin Platform Health, Usage & MRR Dashboard | `/admin` overview shipped (022+023 policies); MRR/trial conversion await P1.1 billing data |
| **P1** | `[x] Done` | Resettable Demo Portfolio & Guided Onboarding Checklist | `apps/api/src/demo/`, `030_demo_and_activation_funnel.sql`, `GettingStartedCard` + `DemoDataSection` in `/settings`, sample POS catalog with GS1 GTINs & OTC recipe |
| **P1** | `[x] Done` | Scheduler / Cron Infrastructure (Idempotent, Audited) | `apps/api/src/jobs/`, `025_jobs.sql`, `POST/GET /internal/jobs/run` (`CRON_SECRET` timing-safe / admin JWT), `backup-artifact-check` registered (local-only) + `export-jobs` sweeper (exports slice); Vercel Cron founder-applied for server-side jobs (`docs/observability.md`) |
| **P1** | `[x] Done` | Active Sessions & Per-Device Revocation (ex-P2.2, promoted) | `047_user_sessions.sql`, hashed JWT `session_id` tracking in `SessionsService` + `SupabaseAuthGuard`, `GET /auth/sessions` + `DELETE /auth/sessions/:id` + `POST /auth/sessions/revoke-others`, shared `ActiveSessionsSection` in both apps (lists Nexestate-seen devices; Supabase Admin API limitation noted honestly) |
| **P1** | `[~] Partial` | Activation Funnel Analytics | `apps/api/src/funnel/`, `030_demo_and_activation_funnel.sql`, `GET /admin/funnel` + `/admin` funnel card; `trial_converted` awaits P1.1 billing |
| **P2** | `[x] Done` | User-Facing Audit Log Viewer | Shipped: Slice 4B (`041_audit_retention_and_policies.sql`, `AuditController` `/audit-logs` + CSV export + `audit-log-retention` job, global/tier/tenant retention ceilings, `/settings` viewer in both apps, operational lease/rent/member/org wiring) |
| **P2** | `[x] Done` | Automated Tenant & Guest Notifications (WhatsApp + Email) | Shipped: Slice 4C (`043_notifications.sql`, `NotificationsModule` + `notifications-sweep` job, Brevo email + pre-filled `wa.me` links for rent due/overdue/receipt, lease expiry, lodge confirmation, dorm fees & POS credit balances, `/settings` preferences & log) |
| **P2** | `[x] Done` | Document Vault (KYC, Leases, Guest IDs & Bills) | Shipped: Slice 4A (`040_document_vault.sql`, private `org-vault` bucket + quota enforcement, `/vault` + entity attachments) |
| **P2** | `[x] Done` | Tax / GST & Accountant Export Pack | Shipped: Slice 4D (`045_tax_and_accountant_pack.sql` + `049_pos_customer_state_and_vendor_tax_heads.sql`, GSTIN mod-36 check digit, POS buyer state, Rule 88A ITC netting `gst-netting.util.ts`, portal-format GSTR-1 JSON, completeness warnings, chunked monthly streaming CSV/NDJSON exports up to 10 years, 7-sheet `.xlsx` pack) |
| **P2** | `[x] Done` | Tenant / Guest Payment Collection Links (UPI / Gateway) | `053_payment_links.sql`, `apps/api/src/payment-links/`, zero-fee `upi://pay?...` deep links + vector SVG QR (`qrcode`), optional Razorpay/Cashfree HMAC-SHA256 webhook seam (`503` when unset), public `/pay/[token]`, `/payment-links` management & advisory-locked reconciliation into Rent/Lodge/Dorm ledgers |
| **P2** | `[x] Done` | Tenant & Guest Self-Service Portal (Magic-Link) | `054_portal_access_tokens.sql`, `apps/api/src/portal/`, zero-seat SHA-256 magic links, `resolve_portal_token()`, public `/portal/[token]` (agreements, dues, receipts, active UPI payment links, maintenance submission/tracking), `PortalAccessSection` in `/payment-links` |
| **P2** | `[x] Done` | Feature Flags / Staged Rollout | `050_org_locale_and_feature_flags.sql`, `apps/api/src/feature-flags/`, global kill switch, deterministic SHA-256 rollout %, per-org overrides, `@RequiresFlag`/`FeatureFlagGuard`, `GET /feature-flags/current`, `/admin/feature-flags` console |
| **POS-P1** | `[~] Partial` | Separate POS Frontend (`apps/pos-web`) on Shared API/DB/Auth | Shared `packages/pos-ui` (Slice 2A), vouch-gated `apps/pos-web` Next 16 MVP (Slice 2B), hardened Cashier PIN (`031`/`032`, Slice 2C), and unified payments redesign (`034_pos_payments_redesign.sql`: split tenders, partial returns/credit notes, held orders, customer advances & credit ledger, vendor bills, document-scoped/terminal-prefixed sequences, round-off, async digital states, offline idempotency — Slice 2D) shipped; deployed at `https://nexestate-pos-web.vercel.app` (2026-12-24); IndexedDB offline sync & ESC/POS hardware drawer seam (Slice 2E) queued |
| **P3** | `[x] Done` | Maintenance & Housekeeping Tickets (Linked to Expenses) | `051_maintenance_tickets.sql`, `apps/api/src/maintenance/`, status transitions, lodge/dorm housekeeping auto-clean on resolve, idempotent Finance expense posting (`source_type='maintenance_ticket'`), portal submission, `/maintenance` UI |
| **P3** | `[x] Done` | Utility Sub-Metering (Electricity / Water) | `052_utility_submetering.sql`, `apps/api/src/utilities/`, integer milli-unit readings & BigInt paise billing (zero float drift), bills into `rent_charges`/`lodge_charges`/`dorm_fee_charges`, `/utilities` UI |
| **P3** | `[x] Done` | Scheduled Automated Owner Digest Reports | `055_owner_digests.sql`, `apps/api/src/digests/`, `owner-digest` job on `JobRunnerService`, weekly/monthly email summary + preview + send-now + idempotent delivery logs, shared `DigestSettingsSection` in both apps |
| **P3** | `[x] Done` | Org-Level Currency & Timezone Settings | `050_org_locale_and_feature_flags.sql` (`organizations.locale` + currency/locale CHECKs), `GET/PUT /organizations/current/locale` (IANA timezone validation), `formatMoney`/`formatTimestamp` in `@nexestate/api-client`, shared `LocalizationSettingsSection` in both apps |
| **P3 (deferred)** | `[ ] Not Started` | Phone / SMS OTP 2FA Evaluation | Deferred indefinitely: TOTP shipped; carrier DLT/per-SMS costs make SMS the worst option. Revisit only via WhatsApp OTP |

---

## Execution Sequence

> Priority (P0–P3) is severity, not sequence. Execute in the waves below; several P1 items must jump ahead of unfinished P0s, and P0.2 (legal) only needs to *start* first — it finishes at the billing gate. Within a wave, items marked parallel can run concurrently.

### Wave 0 — Safety & Launch Plumbing (parallel tracks, start now)
1. **P0.5 Backups / PITR / restore drill** — first, because nearly everything below adds migrations; want a proven restore before schema-heavy work.
2. **P0.1 Sentry alerts + source maps, P0.6 uptime alerting** — observability before more surfaces; the future POS app needs its own monitors.
3. **P0.4 mail module (first half)** — *shipped as Brevo HTTP API (`MailService`, graceful skip when unconfigured; approve/revoke emails wired) + Supabase Auth custom SMTP, both delivery-verified 2026-12-14 (`docs/mail-setup.md`); domain SPF/DKIM/DMARC deferred until a domain exists.* Unlocks approval emails, billing receipts, support replies, notifications, digests.
4. **P0.2 legal — start Day 1, finish at billing gate** — counsel review is the longest external lead time; blocks payment-gateway approval and paid launch, not coding.
- **Gate:** restore drill passed/recorded, alerts firing, test mail delivered with DKIM aligned.

### Wave 1 — Shared Platform Foundations
5. **P1.6 Scheduler / cron** — jumps the queue despite its P1 label: billing grace transitions, async exports, notifications, digests all depend on it.
6. **P1.7 Active sessions** — quick win; build in the shared auth package so `pos-web` inherits it.
7. **P0.4 support tickets (second half)** — mail exists now; link impersonation consent (S3) *(shipped: `028_impersonation_support_ticket.sql`, server-side consent gate + workspace scoping + auto-revoke on resolve/close, `/admin/support` View-as).*
8. **P1.2 anytime export** — async via scheduler, signed-URL download. Hard-delete purge stays deferred until Document Vault + billing exist.
9. **Dual-entitlement refactor** (first part of P1.1) — split `OrgPlan` into `propertyPlan` + `posPlan` *before* the POS app gets users.
- Adopt an **audit-capture convention** now (recording half of P2.1) *(shipped: `029_audit_logs.sql`, global `AuditService`, auth/quota/admin/export/support events)*; the viewer UI is Wave 5. Every feature below emits audit events.

### Wave 2 — Activation
10. **P1.8 funnel events (minimal)** — instrument *as part of* step 11, not after it *(shipped: `030_demo_and_activation_funnel.sql`, global `FunnelService`, `GET /admin/funnel` + `/admin` overview card; `trial_converted` awaits P1.1).*
11. **P1.5 demo portfolio / checklist + sample POS catalog** — fastest time-to-value for both products *(shipped: `apps/api/src/demo/`, tracked/resettable `demo_seed_records`, idempotent seeding for full/property/pos modes, `GettingStartedCard` + `DemoDataSection`, What's New).*
12. **P1.3 CSV importer** — after demo proves value; entity order depends on launch product (POS products first if POS launches first). Then surface funnel in **P1.4**.

### Wave 3 — POS Standalone App
13. **POS component extraction + standalone business** — move POS UI to a shared package; shop GSTIN/address self-contained so a POS org runs with zero properties.
14. **POS-P1 `pos-web` MVP** — can ship as vouch-gated beta (S1 approval + `billing_exempt`) before billing exists.
15. **Cashier PIN** — before any real multi-cashier pilot; needs Wave-1 seat-metering clarity + audit capture.
16. **Payments data-model redesign — design once:** split tenders, partial returns, held orders together with offline idempotency/invoice-series design (POS-P1 items in the POS section below). All three reshape the checkout/order schema; sequential migrations would mean rework *(shipped: Slice 2D (`034`/`035`/`036`) + Slice 2F IndexedDB offline sync & global `barcode_reference` delta cache).*
17. **Printer / cash drawer** — independent track, parallelizable after MVP *(shipped: Slice 2E — `escpos-printer.ts`, Web Serial / local bridge / ESC p drawer kick, `POST /pos/order/:id/print` + `POST /pos/:businessId/drawer/kick`, DUPLICATE watermarks).*
18. **Shifts** — after PIN (needs cashier identity); persisted shift replaces typed-float day-end report *(shipped: Slice 2E — `037_pos_shifts_and_print_audit.sql`, `pos_shifts` + `PosShiftsService` + `PosShiftModal` + toolbar Shift status).*

### Wave 4 — Monetization
19. **P1.1 billing** — unblocked here: legal (Wave 0), mail receipts (Wave 0), scheduler grace jobs (Wave 1), dual entitlement (Wave 1). If charging from day one, this wave moves before POS *public* launch — but after POS MVP beta.
20. **P1.4 MRR / trial-conversion completion** — was waiting on billing data.

### Wave 5 — Retention (P2, dependency order)
21. **P2.4 Document Vault** — unlocks P0.3 storage-quota enforcement, ticket screenshots, portal receipts *(shipped: Slice 4A — `040_document_vault.sql`, private `org-vault` bucket + `docs/document-vault-setup.md`, live `storageMb` enforcement, `/vault` + entity KYC/Lease/Guest/Expense/Vendor/Support attachments).*
22. **P2.1 audit log viewer** — UI over events captured since Wave 1 *(shipped: Slice 4B — `041_audit_retention_and_policies.sql`, owner-only `/audit-logs` + CSV export, global/tier/tenant retention + `audit-log-retention` cron job, shared `AuditLogSection` in `property-web` + `pos-web`, operational lease/rent/member/org audit events).*
23. **P2.3 notifications** — mail + scheduler ready; email/`wa.me` first, WhatsApp API later. Credit reminders (POS-P2) ride on this *(shipped: Slice 4C — `043_notifications.sql`, `NotificationsService` + `notifications-sweep` job, one-click `wa.me` & email actions across Rent/Leases/Lodge/Dormitory/POS Credit, `/settings` preferences + delivery log).*
24. **P2.5 Tax / GST & accountant export pack** — after the payments model settles (Wave 3, step 16), else tax handling for split tenders/returns gets reworked *(shipped: Slice 4D — `045_tax_and_accountant_pack.sql`, `AccountingModule` + `tax.util.ts`, org tax profile, lease/rent GST & TDS, hospitality GST, one-click `.xlsx`/`.csv`/`gstr1.json` exports across `/settings` & `/finance`).*
25. **P2.6 payment collection links** — reuses P1.1 provider/webhook machinery; needs P0.2 complete.
26. **P2.7 tenant self-service portal** — needs Vault (receipts) + mail (magic links).
27. **P2.8 feature flags** — only once `pos-web` ships independently.

### Wave 6 — Selective P3 + Deferred Items
28. **P3.3 owner digest** — quick win once scheduler + mail exist; may pull forward after Wave 1.
29. **P3.1 maintenance tickets** — value rises after P2.7 (tenants submit requests).
30. **P3.2 utility sub-metering** — independent; build when a property customer asks.
31. **Hard-delete purge productization** — after export + Vault + billing all exist.
32. **P3.4 org currency/timezone** — last; when expanding to multi-currency/multi-timezone organizations.
33. **P3.5 SMS OTP** — dropped; no sequence position.

**Critical path:** `P0.5 backups → P0.4 mail → P1.6 scheduler → dual entitlement → P1.1 billing → P1.4 MRR`, with POS extraction/MVP (Wave 3) in parallel from Wave 1 and legal (P0.2) as a long-lead parallel track gating Waves 4–5. Longest poles: counsel review and offline-POS design — start both early, finish both late.

**First paid-launch gate (both products):** Waves 0–1 complete, Wave 4 billing live, POS Waves 3 steps 13–15 complete (plus printer if selling to physical counters). Everything in Waves 5–6 can follow with paying customers aboard.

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
- **Implemented:** `apps/api/migrations/018_impersonation_sessions.sql` + `028_impersonation_support_ticket.sql`, `apps/api/src/impersonation/`, `packages/auth/src/impersonation.tsx`, integrated with `SupabaseAuthGuard`, `TwoFactorGuard`, `/admin/accounts`, and `/admin/support`.
- **What's Live:** Audited, time-bounded platform-admin impersonation across roles for reproducing customer issues without passwords, with optional ticket-consent linkage (`supportTicketId` enforces `consent_support_access = true`, open/in-progress status, workspace scope, and auto-revokes on ticket resolve/close).

### [x] S4. Global API Rate Limiting
- **Implemented:** `apps/api/src/common/throttle/throttle.guard.ts` registered globally via `APP_GUARD` in `apps/api/src/app.module.ts`.
- **What's Live:** ESM-compatible request throttling protecting the NestJS API on Vercel/Node.

---

## P0 — Pre-Launch Guardrails & Observability (Before Inviting External Users)

### [x] P0.1. Sentry Error Tracking & Full-Stack Observability
**Current State:** Correlated request & auth event logging, filters and `WebDiagnosticsSection` shipped (`ecfd81b`). Sentry SDKs are wired across API, property-web, and pos-web: API 5xx capture plus service-level capture for locally handled failures, shared API-client capture for browser/server request failures, and browser, server, edge and error-boundary capture in both web apps. Reporting is DSN-gated, PII collection is disabled, error events sample at `1.0` by default, traces at `0.1`, and versions are pinned.
- **Shipped (2026-12-12, ₹0 decisions):** Sentry SaaS (free) confirmed live with API + property-web projects; smoke-test event verified end-to-end from the local stack. Web source-map upload wired via `withSentryConfig` (`@sentry/nextjs/config`) in `next.config.ts` — builds without `SENTRY_ORG`/`SENTRY_PROJECT`/`SENTRY_AUTH_TOKEN` skip upload and still pass. Alert channel: **email only, instant per new issue** (no Slack/Discord).
- **Completed (2026-12-24, NX-1):** Created `nexestate-pos-web` Sentry project; set `SENTRY_ORG=christopher-paul`, per-project `SENTRY_PROJECT`, Sensitive `SENTRY_AUTH_TOKEN` (scopes `org:read`, `project:read`, `project:releases`, `project:write`), and `SENTRY_ENVIRONMENT` (`production`/`preview`) on Vercel projects `nexestate-api`, `nexestate-web`, and `nexestate-pos-web`; created **New issue (instant email)** and **Regression (instant email)** issue-stream alert workflows targeted to the founder email in all three projects; redeployed both web apps and confirmed *Successfully uploaded source maps to Sentry* in build logs. Full runbook in `docs/observability.md`.
  - **API source maps:** Deferred (Nest output is unminified and readable); API Vercel project carries the Sentry release envs if revisited.
  - **Quota Tuning:** Review trace volume after real traffic; lower `SENTRY_TRACES_SAMPLE_RATE` in Vercel envs if it dominates the free quota (founder decision, env-only).
- **Decisions Confirmed (2026-12-12):** Sentry SaaS free; email-only instant alerts; web-only source maps; traces kept for now pending observed volume. Session Replay stays disabled.

### [~] P0.2. Legal & Compliance Pages (`(marketing)` & `(auth)`)
**Goal:** Publish legal pages required for SaaS trust and payment-gateway (Razorpay/Stripe) onboarding approval.
- **Current State (2026-12-24, NX-2):** Beta-ready routes `/terms`, `/privacy`, `/refunds` and `/security` are live with a shared `LegalPage` and beta notice, `LegalLinks` footers, and signup links. All `[TODO: ...]` placeholders are removed from `src/lib/legal.ts` and the four pages: entity is **Christopher Paul (sole proprietor), trading as Nexestate**, jurisdiction **India**, grievance officer **Christopher Paul**, contact/support/grievance email `chrisindark.notafraid@gmail.com`, effective/last-updated **24 December 2026**. Pages describe the free beta (no charges, no payment details collected, 14-day notice for material term changes), current processors (Supabase, Vercel, Brevo, Sentry, UptimeRobot), self-serve export/purge cancellation flow, and real retention periods (account/workspace data while active + 30-day backups, audit logs 30 days free default / up to 365 internal, system audit 90 days, request logs short hosting window, Sentry 30-day lookback, 6-hourly local + nightly off-site backups with 30-day retention and quarterly restore drills).
- **Remaining Scope:**
  - Have the completed policies reviewed by qualified counsel before paid launch or submitting them for payment-gateway approval.
  - Add payment-processor and paid-plan billing/refund terms after the beta when billing is designed (intentionally omitted from beta pages).
  - Add links to checkout/billing screens when those screens exist (P1 Billing).
- **Decisions Confirmed (2026-12-24):** Beta uses founder defaults — sole proprietor Christopher Paul trading as Nexestate, India governing law, `chrisindark.notafraid@gmail.com` for support/grievance/security, address stated as India with full postal address on request; refund page documents free-beta no-charge status until paid plans exist.

### [~] P0.3. Per-Organization Usage Quotas & Tier Resource Limits
**Goal:** Prevent any single workspace from exhausting shared PostgreSQL rows or Supabase Storage before/after billing launches.
- **Implemented:** `apps/api/migrations/021_organization_plan_quotas.sql`, `040_document_vault.sql`, `apps/api/src/quotas/` (limits in `quota.constants.ts`), `GET /organizations/current/usage`, usage meters in `/settings` (`UsageQuotasSection`). Enforced with hard-block `403 QUOTA_EXCEEDED` (structured `code/resource/limit/used/plan`) on property create, space create, invitation create (pending invites reserve seats) + accept, member reactivation, POS checkout (Asia/Kolkata calendar month), and Document Vault `storageMb` uploads (`assertCanStoreBytes`); each check runs inside the caller's tenant transaction under a per-org advisory lock.
- **Decisions (confirmed 2026-12-11):** Tiers — free: 1 property / 10 spaces / 1 seat / 100 POS-mo / 100 MB · starter: 3 / 50 / 3 / 1000 / 1 GB · pro: unlimited properties, spaces, POS / 25 seats / 10 GB. `billing_exempt` orgs are unlimited (server-only flag); all orgs existing at migration time were grandfathered exempt, new orgs default to free.
- **Remaining:** Tier changes become self-serve with P1 billing (plan upgrades will be a server-side `organizations.plan` update behind the entitlement guard).

### [~] P0.4. Transactional Email Support & In-App Customer Support Tickets
**Current State:** Supabase Auth handles password reset/confirmation/invite resends (`318cd00`, `2fbf0c7`), and `/help` is currently a static glossary/guide. **Mail module shipped 2026-12-12, delivery-verified 2026-12-14:** `apps/api/src/mail/` — global `MailService` over the Brevo HTTP API (fetch, no new dependency), never throws (skipped/error results logged + returned), wired into account approve/revoke emails; Supabase Auth custom SMTP (Brevo SMTP) verified end-to-end via a real magic-link mail in Brevo's transactional log. **Support tickets shipped:** `apps/api/src/support/` + `024_support_tickets.sql` — `/help#support` form (org/user identity from JWT, sanitized route, app version + correlation ID attached, optional support-access consent), email notification to the support inbox with Reply-To = customer (`docs/mail-setup.md`), per-workspace ticket list, and platform-admin list/status updates (`GET /support/admin`, `PATCH /support/:id/status`) with `/admin/support` UI. RLS verified locally (own-org visible, other-org/no-context hidden, platform-admin reads, tenants cannot update status).
- **Remaining Scope:**
  - **Transactional Mail Module (shipped):** Brevo free tier — `MailService` over the HTTP v3 API (`BREVO_API_KEY` = v3 API key `xkeysib-…`, `MAIL_FROM_EMAIL` = verified sender; graceful skip when unset), approve/revoke emails wired; smoke tests `pnpm --filter api run mail:test -- you@example.com` (app mail) and `pnpm --filter api run mail:test:auth -- <existing account email>` (Supabase Auth SMTP magic link). Setup/runbook: `docs/mail-setup.md`. Remaining: custom-domain SPF/DKIM/DMARC when a domain is bought (best-effort placement until then); later mail flows (billing receipts, security-change notices, alerts) reuse `MailService`.
  - **In-App Support Ticket Submission (shipped):** as described in Current State; ticket consent (`consent_support_access`) gates and links ticket-scoped impersonation sessions (`028_impersonation_support_ticket.sql`, `CreateImpersonationDto.supportTicketId`, workspace-scoped in `SupabaseAuthGuard`, auto-revoked when a ticket is resolved/closed, `/admin/support` View-as action), and screenshot attachments upload via the private Document Vault (`040_document_vault.sql`, `SupportSection`, `/admin/support` screenshot links).
- **Decisions to Confirm:** Email provider choice; optional customer toggle ("Grant temporary support access for this ticket").

### [x] P0.5. Automated Local Backups, PITR Decision & Restore Drills
**Goal:** No single-point data loss before real customer data exists. Supabase Free tier has no PITR or managed backups (`docs/backups.md:3`).
- **Current State (2026-12-24, NX-3):** `pnpm db:backup` produces a verified dump (`pg_restore --list`) + `.sha256` sidecar and exports Supabase Auth users (`auth-users-<stamp>.json`, password material stripped, ids preserved) via the Admin API. A per-user launchd job (`apps/api/scripts/install-local-backup.sh`, every 6h) runs it automatically; 30-day local retention prunes dumps, sidecars, and Auth exports. First restore drill passed 2026-12-11 (migrate → data-only restore into disposable PG17: row counts matched source exactly, RLS intact, ~3s; logged in `docs/backups.md`).
  - **Encrypted offsite copy (GitHub artifact):** `.github/workflows/backup.yml` runs nightly at 03:00 Asia/Kolkata (30-day artifact retention, AES-256/PBKDF2 when `BACKUP_ENCRYPTION_PASSPHRASE` is set). Verified 2026-12-12 (run `48935574932`) and re-verified 2026-12-24: all 12 nightly scheduled runs since 2026-12-13 succeeded (plus the 2026-12-12 manual dispatch; latest run `51484415709`, 1m23s); latest artifact contained only `.enc` files + `.sha256` sidecars, log confirmed `Artifacts encrypted with AES-256 (PBKDF2). Plaintext removed.`, and the downloaded artifact decrypted locally with both checksums `OK` and readable via `pg_restore --list`. Google Drive support deferred by founder decision.
  - **Free-beta RPO/RTO documented (`docs/backups.md`):** RPO **6 hours** while the backup host is awake (nightly off-site copy; manual dump before migrations), RTO best effort within **1 business day end-to-end** with measured database restore **~3s** (2026-12-11 drill). PITR stays **post-beta / paid-launch gate** (Supabase Pro when paying customers exist; Free tier has no PITR).
  - **Drill cadence:** Re-run quarterly and after schema-changing migrations (procedure + log in `docs/backups.md`); scratch must match production PG major (17).
- **Decisions Confirmed (2026-12-24):** Local-first + encrypted GitHub artifact off-site store; passphrase stored in password manager and GitHub secret; free-beta RPO 6h / RTO best-effort 1 business day; PITR deferred until paid launch.

### [x] P0.6. Uptime / Health Alerting
**Goal:** Know the platform is down before customers report it; Sentry (P0.1) captures errors, not downtime.
- **Current State (2026-12-24):** Three UptimeRobot free HTTP monitors live at 5-minute intervals with email alert contact `chrisindark.notafraid@gmail.com`: property web `https://nexestate-web.vercel.app/` (id `805000215`), POS web `https://nexestate-pos-web.vercel.app/` (id `805151117`, added after deploying pos-web), and API health `https://nexestate-eta.vercel.app/api/v1/health` (id `805000206`). Documented in `docs/observability.md`.
- **Remaining:** Status-page decision deferred until paying customers exist.
- **Note:** With the separate POS frontend (see "POS Standalone Product"), each app and the shared API need independent monitors — a POS outage must not page as a property outage and vice versa.

---

## P1 — Monetization, Data Lifecycle & Launch Readiness

### [~] P1.1. SaaS Billing, Subscriptions & Owner/Co-Owner Paywall Bypass
**Goal:** Put Nexestate behind a paid subscription paywall while preserving complimentary, unrestricted access for the founder and designated co-owners.
- **Scope:**
  - **Server-Side Paywall:** NestJS entitlement guard/service as the authoritative boundary (`trialing`, `active`, `past_due`, `canceled`, `paused`), with idempotent webhook sync and `apps/property-web` upgrade/billing UI.
  - **Dual Product Entitlement (POS split):** The current single `OrgPlan` (`apps/api/src/quotas/quota.constants.ts`) couples property and POS limits (e.g. free = 1 property **and** 100 POS orders/mo). Split into independent `propertyPlan` + `posPlan` entitlements per organization so a standalone POS customer is not metered on properties and vice versa; a bundle discount applies when both are active. `billing_exempt` remains organization-level and bypasses both.
  - **Owner & Co-Owner Paywall Bypass:** Server-enforced `billing_exempt` / `complimentary` flag (at organization and/or internal allowlist level) checked before external subscription checks, never mutable from client signup flows. Co-owners in exempt orgs inherit full access automatically.
  - **Money & Tax:** Store amounts as integer paise (`INR`) and handle tax/GST invoice fields.
- **Decisions to Confirm:** Payment provider (Razorpay vs. Stripe vs. Lemon Squeezy/Paddle); pricing model (flat per-org vs. tiered by properties/units vs. per-seat, per product); grace-period read-only mode on expired subscriptions; bundle pricing when both products are active.

### [~] P1.2. Self-Serve Data Export (Anytime); Portfolio Hard Delete Deferred
**Goal:** Customers can export everything they own at any time (portability/trust). Irreversible purge is deliberately deferred behind it.
- **Scope (P1 — anytime export):**
  - **Self-Serve Export:** Generate a `.zip` archive (JSON + CSV tables for properties, buildings, floors, spaces, businesses, tenants, leases, rent, finance, lodge, dormitory, POS, and audit logs, plus uploaded files) strictly scoped to `organization_id`, downloadable by an owner without contacting support. Reuse this artifact as the pre-delete backup below.
- **Deferred (hard delete):**
  - **Irreversible Purge:** Require step-up 2FA + typed confirmation + backup download acknowledgement; delete all org-scoped DB rows in a transaction, purge Storage objects, cancel any active SaaS subscription, and retain only minimal legal/tax billing records if required.
  - **Interim:** Until self-serve purge ships, deletion requests are superadmin-assisted (manual, audited via S3 impersonation trail) rather than a product surface.
- **Decisions to Confirm:** Sync download vs. async background job with signed URL; whether to also delete the Supabase Auth user if they have no other organizations.

### [x] P1.3. Bulk CSV / Excel Onboarding Importer
**Goal:** Remove onboarding friction for owners migrating from spreadsheets, Tally, or legacy property registers.
- **Implemented:** `apps/api/src/imports/` (`GET /imports/templates`, `GET /imports/templates/:entityType?format=csv|xlsx`, `POST /imports/execute`), zero-dependency OOXML `.xlsx` + RFC-4180 CSV parser/writer (`apps/api/src/common/xlsx.util.ts`), and `/import` guided onboarding UI (`GuidedImporter`) linked from `GettingStartedCard`, `/settings`, and `More` nav.
- **What's Live:** Ordered migration pipeline (`properties -> buildings -> spaces -> tenants -> leases -> products`) with downloadable CSV and Excel `.xlsx` templates, `dryRun` validation preview, row-level error reporting, quota checks (`properties` / `spaces`), transactional batch insert under `nexestate_app` RLS, audit logging (`import.completed`), and activation funnel milestones (`first_property_created`, `first_tenant_or_lease_created`, `first_pos_product_created`).
- **Decisions:** Unified property hierarchy + POS product importer supports both property-first and POS-first workspaces according to module enablement.

### [~] P1.4. Superadmin Platform Health, Usage & MRR Dashboard
**Goal:** Give the founder operational visibility across all tenant organizations inside `/admin`.
- **Shipped (2026-12-11):** `/admin` hub (superadmin-only nav entry points: desktop header + mobile More menu), `/admin/accounts` approvals/view-as (pre-existing), and `/admin/organizations` quota console — searchable/paginated org list with plan tier + billing-exempt management, live usage counts, and last-activity timestamps (`GET/PATCH /admin/organizations`, migration `022_platform_admin_org_policies.sql`). Advancing P0.3 plan changes no longer requires direct DB edits.
- **Shipped (2026-12-11, overview):** `GET /admin/overview` platform aggregates on the hub — org totals by plan/exempt + created-last-30d, signup funnel (pending/approved/revoked), platform totals (properties, spaces, active seats, POS orders this month, database size), module adoption (orgs with tenants/reservations/allocations/orders), and quota-risk orgs per resource (migration `023_platform_admin_adoption_policies.sql`). Real-time queries; no cached snapshots needed at current scale.
- **Remaining Scope:** MRR and trial-conversion summary — no billing/subscription data source exists until P1.1 ships, so the dashboard shows plan mix + approval funnel instead of invented revenue. Revisit when P1.1 lands.
- **Decisions to Confirm:** Which metrics need real-time queries vs. cached daily snapshots.

### [x] P1.5. Resettable Demo Portfolio & Guided Onboarding Checklist
**Goal:** Help new trial signups experience Dashboard, Rentals, Lodge, Dormitory, and POS value within 2 minutes.
- **Implemented:** `apps/api/src/demo/` (`GET /organizations/current/demo`, `POST /organizations/current/demo/seed`, `POST /organizations/current/demo/reset`), `030_demo_and_activation_funnel.sql` (`demo_seed_records` + `organizations.demo_seeded_at` / `demo_mode`), `GettingStartedCard` + "What's new" toggle on `/dashboard`, and `DemoDataSection` on `/settings`.
- **What's Live:** Owner-only, quota-checked, idempotent seeding of a sample portfolio (1 property, 2 floors, 5 spaces, tenant + active lease + pending rent bill, lodge room, dorm bed) and a sample POS catalog (standalone tax-ready shop, 5 GS1 EAN-13 products, 1 saved OTC cafe menu item with recipe BOM). Reset removes unreferenced demo records cleanly and soft-archives any item with live downstream transactions.

### [x] P1.6. Scheduler / Cron Infrastructure (Idempotent, Audited)
**Goal:** One trustworthy job runner before building automated notifications/digests on top of it.
**Shipped:** `JobRunnerService` over a Postgres audit table (`025_jobs.sql`) behind `POST/GET /internal/jobs/run` — Vercel-Cron-compatible internal HTTP endpoint (no always-on worker on serverless), `Asia/Kolkata` daily idempotency keys, per-job `JOB_<NAME>_DISABLED` kill switch, failed/stale-running (>10m) reclaim-retry under the same key. `backup-artifact-check` is the starter job (local dumps only — never schedule it on Vercel); `export-jobs` registers with the exports slice.
- **Scope:**
  - Job execution mechanism suited to the Vercel/serverless topology (e.g. pg_cron, Vercel Cron hitting an authenticated internal endpoint, or a queue worker) — decide once, reuse everywhere.
  - Per Roadmap Phase 7 rules: every job defines trigger/schedule, timezone (`Asia/Kolkata`), idempotency/dedupe key, retry + failure handling, disable switch, and an audit/log record of each run.
- **Unlocks:** P2.3 notifications, P3.3 owner digests, P0.5 backup scheduling checks, subscription grace-period transitions (P1.1).

### [~] P1.7. Active Sessions & "Sign Out All Devices" (ex-P2.2, promoted)
**Goal:** Let users view active sessions and revoke compromised or forgotten devices. Promoted from P2 because it is cheap via Supabase Auth session management and directly complements shipped 2FA (S2).
- **Scope:**
  - Session list & "Revoke other sessions" action in `/settings/two-factor` or security settings using Supabase Auth session management.
  - Applies identically in both frontends (property-web and the future POS app) — build against the shared auth package, not per-app.

### [~] P1.8. Activation Funnel Analytics
**Goal:** Measure whether onboarding/demo (P1.5) actually activates trial orgs, instead of guessing.
- **Implemented:** `apps/api/src/funnel/` (`FunnelService`), `030_demo_and_activation_funnel.sql` (append-only `activation_funnel_events` with `UNIQUE (organization_id, event_name)`), wired into account approval, onboarding completion, demo seeding, property/business creation, tenant/lease/product creation, rent payment, and POS checkout; surfaced via `GET /admin/overview`, `GET /admin/funnel`, and `/admin` dashboard.
- **Remaining:** `trial_converted` milestone once P1.1 billing ships.

---

## P2 — Trust, Governance & Customer Retention Multipliers

### [x] P2.1. User-Facing Audit Log Viewer
**Goal:** Build owner confidence when delegating operations to managers, accountants, and cashiers.
- **Slice 4B shipped (`041_audit_retention_and_policies.sql`):**
  - **Recording & operational coverage (`apps/api/src/audit/`):** Append-only `audit_logs` (`029_audit_logs.sql`, `UPDATE`/`DELETE`/`TRUNCATE` revoked from `nexestate_app`), global `AuditService` (automatic correlation ID, IP, impersonator attribution, secret-key redaction), capturing auth, quotas, admin, impersonation, exports, support, documents, POS (`pos.*`), tenancy (`lease.*`, `rent.*`), team/invitations (`member.*`), and workspace config (`organization.modules_updated`, `audit.retention_updated`).
  - **User-facing viewer & CSV export (`AuditController` + `AuditLogSection`):** Owner-only `GET /audit-logs` (category, action/actor/resource search, `Asia/Kolkata` date range, pagination), `GET /audit-logs/export` (formula-safe CSV), and shared `AuditLogSection` in `/settings` across both `apps/property-web` and `apps/pos-web`.
  - **Global & tenant retention policies (free-tier DB protection):** Tier ceilings (`free` 30d, `starter` 90d, `pro` 365d, `billing_exempt` up to `AUDIT_LOG_GLOBAL_MAX_RETENTION_DAYS`), optional per-tenant `organizations.audit_retention_days` (`7..planMaxDays`, configurable in `/settings` and `/admin/organizations`), and daily `audit-log-retention` job (`AuditRetentionJob` via `JobRunnerService`) pruning expired rows in bounded batches through `SECURITY DEFINER` `public.prune_expired_audit_logs(...)`.

### [ ] P2.2. Active Sessions & "Sign Out All Devices" — Promoted to P1.7
Promoted to **P1.7** (cheap via Supabase, complements shipped 2FA). See P1.7 above; this heading is kept so existing references to "P2.2" still resolve.

### [x] P2.3. Automated Tenant & Guest Notifications (WhatsApp + Email)
**Goal:** Improve rent collection speed and guest professionalism.
- **Slice 4C shipped (`043_notifications.sql`):**
  - **Channels & Templates (`apps/api/src/notifications/`):** Email via `MailService` (Brevo) and pre-filled `https://wa.me/<digits>?text=...` share links (`normalizeWhatsAppDigits` + localized templates) for rent due, overdue nudges, rent receipts, lease expiry alerts, lodge booking confirmations, dormitory fee reminders, and POS credit balances.
  - **Idempotent Scheduler & Opt-Out Controls:** `notification_settings` (per-org channel & trigger toggles + lead-day thresholds) and `notification_logs` (`UNIQUE (organization_id, idempotency_key)` preventing duplicate sends); `notifications-sweep` job registered on `JobRunnerService` (also manually runnable from `/admin`).
  - **UI Integration:** `NotificationSettingsSection` in `/settings` across both `apps/property-web` and `apps/pos-web`, plus inline `NotificationActionButtons` (`WhatsApp` + `Email`) across Rent, Leases, Lodge, Dormitory, and POS `CustomerCreditModal`.
- **Future Phase:** Official WhatsApp Business API delivery when justified by customer volume.

### [x] P2.4. Document Vault (KYC, Signed Leases, Lodge Guest IDs & Bills)
- **Slice 4A shipped (`040_document_vault.sql`):**
  - **Private org-scoped Storage (`apps/api/src/documents/`):** `public.documents` table (RLS-isolated per `organization_id`, plus `platform_admin_documents_support_select` strictly scoped to `support_ticket` rows), signed upload intent (`POST /documents/upload-url`), server Storage metadata verification + SHA-256 commit (`POST /documents/:id/confirm`), 1-hour signed download URLs (`GET /documents/:id/download-url`), delete with Storage object cleanup (`DELETE /documents/:id`), and audit events (`document.uploaded`, `document.downloaded`, `document.deleted`) over private bucket `org-vault` (`docs/document-vault-setup.md` + `apps/api/scripts/ensure-vault-bucket.mjs`).
  - **Live P0.3 `storageMb` Quota Enforcement:** `QuotasService.assertCanStoreBytes` + `getUsage` now track real byte consumption (`tracked: true`) across active and pending vault uploads and enforce plan limits under per-org advisory locks.
  - **UI Integration:** `/vault` workspace page (`DocumentVaultPanel`), `EntityDocumentsModal` linked directly from Tenants (`tenant_kyc`), Leases (`lease`), Lodge reservations & guests (`lodge_guest_id`), Shop Expenses (`expense_receipt`) & Vendor Bills (`vendor_bill`), plus Support Ticket screenshot upload in `SupportSection` and admin screenshot viewer in `/admin/support`.

### [x] P2.5. Tax / GST & Accountant Export Pack
- **Slice 4D implemented (`045_tax_and_accountant_pack.sql`, pending prod release):**
  - **Organization & Counterparty Tax Profile:** Added `organizations` tax identity (`tax_registration_number`, `tax_legal_name`, `tax_address`, `tax_state_name` via `GET/PUT /organizations/current/tax-profile`) and B2B `tax_id`/`tax_state_name` fields on `tenants` and `lodge_guests` (`TaxProfileSection` in `/settings`).
  - **Leases, Rent TDS & Hospitality Tax:** Added SAC code, GST rate (bps), tax-inclusive mode, and commercial rent TDS rate on `leases` (`rent_charges` tax/TDS breakdown + `rent_payments.tds_deducted_paise` settlement parity) and `lodge_reservations`/`lodge_charges` + `dorm_allocations`/`dorm_fee_charges`, computed deterministically in integer paise via `computeTaxBreakdown` (`apps/api/src/common/tax.util.ts`).
  - **Accountant Export Pack (`apps/api/src/accounting/`):** `GET /accounting/tax-summary`, `GET /accounting/export/gstr1.json` (summary or portal format), `GET /accounting/export/accountant-pack?format=xlsx|csv` producing a 7-sheet Excel `.xlsx` workbook (`Summary`, `ITC_Netting`, `Tax_Invoices`, `HSN_SAC_Summary`, `TDS_Register`, `Finance_Ledger`, `Vendor_Bills`), and `GET /accounting/export/stream` (monthly-chunked CSV/NDJSON up to 10 years), audited via `accounting.pack_downloaded`, and wired via `AccountantPackSection` across `/settings` (`property-web` + `pos-web`) and `/finance`.
  - **Follow-ups (recorded):** portal-format GSTR-1 JSON (CTIN-grouped B2B blocks, HSN summary schema) if CAs need direct portal upload instead of the summary JSON; streaming/chunked exports beyond the 366-day-per-request cap for very large workspaces; GSTIN check-digit (mod-36) validation beyond current shape checks; place-of-supply completeness prompts when org/counterparty state is missing (supply defaults to intra-state) and POS customer state capture for B2C place-of-supply.

### [ ] P2.6. Tenant / Guest Payment Collection Links (UPI / Payment Gateway)
**Goal:** Let Nexestate customers collect rent and booking advances directly from their tenants/guests with automatic ledger reconciliation.
- **Scope:**
  - Generate UPI QR / Razorpay / Cashfree payment links per rent bill or stay folio; webhook updates payment status and posts into `rent` and `finance` automatically.
- **Status:** UPI-manual links + reconcile shipped (`053_payment_links.sql`, `apps/api/src/payment-links/`); Razorpay/Cashfree webhook verification + auto-reconcile shipped, but gateway link *creation* API calls are not wired yet — creating a gateway-provider link returns `503` instead of minting a dead link.
- **Before paid launch:** wire gateway creation; merchant activation (Razorpay/Cashfree test keys are free for sandbox; production keys require business/KYC/bank verification and a public website URL — a custom domain is advisable for activation/branding, `*.vercel.app` works for test webhooks). Gating is env-based (`RAZORPAY_*` / `CASHFREE_*` keys; unset = `upi_manual` only, which needs no gateway account — each org uses its own UPI ID). Beta/free workspaces run fully on `upi_manual`.

### [ ] P2.7. Tenant & Guest Self-Service Portal (Magic-Link)
**Goal:** Reduce owner/staff support overhead without requiring paid workspace seats for tenants.
- **Scope:**
  - Lightweight magic-link portal where tenants can view active lease details, check payment history, download GST/rent receipts, and submit maintenance requests.

### [ ] P2.8. Feature Flags / Staged Rollout
**Goal:** Ship changes to one app/workspace cohort at a time once the POS frontend exists as an independently deployable app.
- **Scope:** Per-organization flags evaluated server-side (extend the `enabledModules` pattern rather than adding a vendor initially); kill-switch for a broken release without redeploy.
- **Defer until:** `apps/pos-web` ships; `enabledModules` + Sentry environments are sufficient before then.

---

## POS Standalone Product — Separate Web App, Shared Backend

> **Decision (2026-12-11):** Build a separate POS frontend (`apps/pos-web`, its own Vercel project/domain and shop-focused onboarding) while keeping **one** NestJS API, one Supabase database/Auth project, and one organization per customer. Do not split the backend or database.

**Why this is cheap now:** POS/Inventory/Expenses are already gated behind the `pos` module (`@RequiresModule('pos')`), a `pos_only` onboarding preset with only `['pos']` enabled is shipped and e2e-tested, member scopes are business-scoped, and auth/api-client/supabase/types/ui are already shared `packages/*`. Checkout posting atomically to the Finance ledger (`finance_transaction_id`, `source_type = 'pos_sale'`) is the core property↔POS integration and stays free.

**Integration contract:**
1. **One identity, one org:** same Supabase user → `organization_members` + `member_scopes` drive access in both apps; a POS-only cashier sees only their business. Cross-app product switcher deep-links with org context (`switchOrganization` already exists).
2. **Dual entitlement:** billing/quotas split into `propertyPlan` + `posPlan` per org (see P1.1); `billing_exempt` stays org-level.
3. **Business stands alone:** a POS org must run with zero properties — shop GSTIN/address must be self-contained on `businesses` (receipt currently surfaces `spaceIdentifier`; lodge/dorm solved the equivalent in migration `014`). Property app Finance (business domain) automatically shows POS income via the shared ledger.
4. **API-first platform features:** support tickets (P0.4), audit viewer (P2.1), sessions (P1.7), usage/quotas render thin in each app — build once in the API.
5. **Extraction cost:** POS UI components currently live in `apps/property-web/src/components/` (`PosView`, `PosWorkspaceClient`, …) — move them to a shared package consumed by both apps rather than forking copies.

### [x] POS-P1. Separate POS Frontend MVP (`apps/pos-web`)
- **Slice 2A shipped:** Extracted shared POS UI (`PosWorkspaceClient`, `StandaloneCheckoutClient`, `PosToolbar`, `PosView`, `PosOrdersView`, `InventoryView`, `ExpensesView`, `PrintableReceiptModal`, `CameraBarcodeModal`, `BusinessProfileModal`, scanner hook & CSV/quick-picks utils) into `packages/pos-ui` (`@nexestate/pos-ui`) with thin barrels in `apps/property-web`; made standalone zero-property businesses self-contained (`pos`-only owners & `pos:manage` managers can create/update GSTIN, address, state via `BusinessesController` or inline `BusinessProfileModal`, 80mm/tax invoice receipts render shop details cleanly with zero properties).
- **Slice 2B shipped:** Scaffolded `apps/pos-web` (Next.js 16 on port `3001`, `src/proxy.ts`, `camera=(self)` `Permissions-Policy`, CSP headers, Sentry config, `vercel.json`) sharing the one NestJS API / DB / Supabase Auth project. Includes vouch-gated signup/login/pending-approval/2FA routes, `PosOnboardingGate` (`pos_only` starter shop setup), `/pos`, `/pos/[businessId]`, distraction-free `/checkout`, `/shops` (GSTIN & address), `/import` (CSV/XLSX catalog importer), and `/settings` (quotas, 2FA, active sessions, support tickets).
- **Release step for founder:** When creating the `pos-web` Vercel project, add its deployment origin to `CORS_ORIGINS` on `apps/api` and register `<pos-web-origin>/auth/callback` in Supabase Auth Redirect URLs.

### [x] POS-P1. Cashier PIN Quick-Login & Terminal Sessions
- **Slice 2C shipped:** Added `031_pos_cashiers.sql` (`pos_cashiers` table with `scrypt` per-business PIN hashes + lockout columns, `businesses.require_cashier_pin` & `businesses.cashier_discount_limit_bps`, plus `cashier_id` / `cashier_name` / `override_by_cashier_id` / `override_by_cashier_name` attribution on `sales_orders`) and `032_pos_cashier_hardening.sql` (HMAC `pin_fingerprint` blind index enforcing per-shop PIN uniqueness among active cashiers, `token_version` for server-side session revocation, `DELETE` grant revoked). `PosCashiersService` issues 8h HS256 `X-Pos-Cashier-Token` sessions without consuming P0.3 workspace member seat quotas (`organization_members`); PIN unlock requires staff selection (no anonymous auto-match) with 5-attempt per-profile lockouts, and terminal lock / PIN reset / deactivation revoke outstanding tokens via `token_version`. Shift Manager overrides (selected manager + PIN, with their own 5-attempt lockout) are required for bill voids and discounts above `cashierDiscountLimitBps` whenever an active manager profile exists. Stock adjustments are attributed in `InventoryService`, cashier name prints on invoices/receipts, and `pos.*` audit events (`pos.cashier.*`, `pos.checkout.completed`, `pos.order.voided`, `pos.stock.adjusted`, `pos.manager_override.*`) are written atomically with checkout/void/stock mutations. Shared `CashierPinModal`, `CashiersManageModal`, toolbar badges, and override prompts live in `packages/pos-ui` across both `apps/property-web` and `apps/pos-web`.

### [x] POS-P1. Offline Checkout Queue & Sync
- **Slice 2F shipped:**
  - **IndexedDB offline store (`packages/pos-ui/src/lib/offline-pos.ts`):** Caches shop `products`, `otc_items`, `customers`, and the full global `barcode_reference` catalog (`GET /inventory/barcode-reference/sync` resumable keyset + `updatedAfter` delta pages) in browser IndexedDB (`nexestate-pos-offline-v1`).
  - **Offline edited SKU creation & FIFO sync:** Scanning a barcode while offline checks cached shop SKUs → cached global `barcode_reference`, pre-filling Quick Register; any **final edited** product fields are saved immediately into both the local business `products` store and offline `barcode_reference` override, queued as a `create_product` mutation, added directly to cart, and replayed in dependency order before subsequent `checkout` mutations (mapping temporary `offprod-*` IDs to server product IDs before hashing/sending).
  - **Device-prefixed provisional receipts & conflict resolution:** Issues collision-free device-prefixed provisional offline bills (`OFF-<TERMINAL_PREFIX>-<SEQ>`), deduplicates sync replays via `clientIdempotencyKey` + `terminalPrefix`, auto-flushes on reconnect, and surfaces `Needs Attention` conflicts in `OfflineSyncModal` without dropping bills.

### [x] POS-P1. Receipt Printer & Cash Drawer Integration
- **Slice 2E shipped (`037_pos_shifts_and_print_audit.sql`):**
  - **Hardware adapter seam (`packages/pos-ui/src/lib/escpos-printer.ts`):** Supports Browser Print, Web Serial (`navigator.serial`), and local ESC/POS print bridge modes (`80mm`/`58mm`), encoding full ESC/POS thermal receipts and `ESC p` cash-drawer kick pulses (`[0x1B, 0x70, 0x00, 0x19, 0xFA]`) on Cash tenders or manual trigger.
  - **Reprint audit & Duplicate marking:** `sales_orders.receipt_print_count` + `last_printed_at`, `POST /pos/order/:id/print`, and `POST /pos/:businessId/drawer/kick` emit `pos.receipt.printed`, `pos.receipt.reprinted`, and `pos.cash_drawer.opened` audit events with cashier identity, automatically stamping `DUPLICATE · Copy #N` across GST invoices, 80mm thermal views, and ESC/POS bytes.

### [x] POS-P1. Split Payments, Partial Returns & Held Orders
- **Slice 2D shipped (`034_pos_payments_redesign.sql`):** Redesigned payments model once across POS, Rent parity & Vendor billing:
  - **Split tenders + async states:** `sales_order_payments` supports mixed `CASH`/`UPI`/`CARD`/`CREDIT`/`ADVANCE` legs with per-leg `PENDING` / `CAPTURED` / `FAILED` tracking (`PATCH /pos/order/:orderId/payments/:paymentId`), `round_off_paise`, and Finance posting per captured leg (`pos_payment`).
  - **Partial settlements & open dues:** `UNPAID` / `PARTIALLY_PAID` / `PAID` + `amount_due_paise` across POS orders, `vendor_bills` + `vendor_bill_payments`, and `rent_charges` / `rent_payments` parity columns.
  - **Document-scoped & device-prefixed numbering + offline idempotency:** `pos_invoice_sequences` scoped by `(document_type, financial_year, terminal_prefix)` for `TAX_INVOICE`, `ESTIMATE`, `CREDIT_NOTE`, and `ADVANCE_RECEIPT`; `sales_orders.client_idempotency_key` deduplicates offline sync replays cleanly.
  - **Partial returns & Credit Notes:** `sales_returns` + `sales_return_items` restock returned quantities safely (`returned_quantity <= quantity`), issue sequential `CREDIT_NOTE` numbers, adjust Finance/open customer credit/customer advance, and enforce Shift Manager PIN overrides.
  - **Held/parked orders:** `pos_held_orders` parks/resumes counter carts via `PosLedgerService`.

### [x] POS-P2. Customer Credit & Advances Ledger
- **Slice 2D shipped (`034_pos_payments_redesign.sql`):** `pos_customers`, `pos_customer_payments` (`ADVANCE_RECEIPT`), and `pos_payment_allocations` track open customer credit (`outstanding_credit_paise`), unallocated advance deposits (`advance_balance_paise`), `ADVANCE` redemptions at checkout, and lump-sum multi-invoice credit settlements (auto-oldest FIFO or explicit allocation map) with Finance ledger sync and `CustomerCreditModal` in `packages/pos-ui`.

### [x] POS-P2. Shift Open/Close & Counter Cash Control
- **Slice 2E shipped (`037_pos_shifts_and_print_audit.sql`):** Persisted `public.pos_shifts` (partial unique open terminal constraint, opening float, live/closing expected cash computed across captured Cash sales excluding `ESTIMATE`, Cash customer collections, Cash refunds, Cash shop expenses, and Cash vendor payouts, physical counted cash, over/short variance, cashier attribution, and `sales_orders.shift_id` auto-tagging) with `PosShiftModal` integrated in both `PosWorkspaceClient`, `StandaloneCheckoutClient`, and `ExpensesView` (`expenses` day-end reconciliation stays intact as the reporting view).

### [x] POS-P2. Barcode Shelf-Label Printing
- **Slice 2G shipped:** Zero-dependency SVG barcode encoder (`packages/pos-ui/src/lib/barcode-svg.ts` — valid GS1 `EAN-13` + universal `Code 128B` fallback for SKUs/custom barcodes) and `BarcodeLabelModal` wired into `InventoryView` (`Print Labels` toolbar button, row checkboxes & selection bar across single or multi-business shops, per-row `Labels` action, A4 24-up / 12-up shelf strips + 50×25mm thermal roll layouts, per-SKU copy counts / `Match stock qty`, toggleable shop name, MRP strikethrough, selling price, pack size, and dedicated `@media print` sheet rules in `property-web` & `pos-web`).

---

## P3 — Operational Differentiators & Higher-Tier Upsells

### [ ] P3.1. Maintenance & Housekeeping Tickets
- Track unit/room repair requests, room-cleaning status, vendor assignment, and post repair costs directly into `expenses` for accurate per-property P&L.

### [ ] P3.2. Utility Sub-Metering (Electricity / Water)
- Capture opening/closing meter readings per space, room, or dormitory bed and auto-calculate monthly utility charges onto rent or stay bills.

### [ ] P3.3. Scheduled Automated Owner Digest Reports
- Weekly/monthly email summary with total collections, pending dues, occupancy %, POS/cafe revenue, and top expenses.
- **Follow-up (recorded):** dispatch claims its idempotency row before sending; a process dying mid-dispatch leaves a `failed / Dispatch in progress.` row with no automatic retry for that period (manual resend uses a fresh manual key). Sweep-based placeholder retry deferred.

### [ ] P3.4. Organization-Level Currency & Timezone Settings
- Move `INR` and `Asia/Kolkata` from hardcoded defaults into per-organization configuration to support international property owners later.

### [ ] P3.5. Phone / SMS OTP 2FA Evaluation — Deferred Indefinitely
- Deferred: TOTP (S2) is shipped; carrier DLT registration and per-SMS costs make SMS the most expensive, weakest option. Revisit only as WhatsApp-based OTP if a user segment demonstrably cannot use TOTP.
