# SaaS & Platform Ideas Backlog

> **Status:** Recorded for future consideration (no development started)  
> **Captured:** 2026-12-02  
> **Related Roadmap Section:** [ROADMAP.md — Phase 8: Commercialization](../ROADMAP.md#phase-8-----commercialization-only-after-internal-use)

## Overview

Goal: Transition Nexestate into a multi-tenant SaaS product behind a subscription paywall while preserving complimentary/unrestricted access for the founder (owner) and designated co-owners.

Each item below is intended to be picked up and implemented independently, one by one.

---

## 1. Portfolio Hard Delete with Downloadable Posterity Backup

**Goal:** Allow an owner to permanently hard-delete their entire portfolio/organization from the system, paired with generating and downloading a complete backup archive beforehand for posterity.

### Scope & Considerations
- **Export / Backup Package (Pre-delete):**
  - Generate a self-contained, human- and machine-readable archive (e.g., `.zip` containing structured JSON/CSV exports of properties, buildings, floors, spaces, businesses, tenants, leases, financial/ledger records, and audit metadata, plus any uploaded documents/attachments if applicable).
  - Ensure export generation enforces strict organization-boundary authorization (`organization_id`) so only the authenticated owner can export and delete their own portfolio.
- **Hard Delete Execution:**
  - Bypass or follow through past soft-deletes to permanently purge organization-scoped records from PostgreSQL (respecting foreign-key order or `ON DELETE CASCADE` within a transaction, plus cleaning up Supabase Storage objects and any external references).
  - Require strong confirmation (e.g., re-authentication / 2FA challenge + typing the portfolio/organization name) and verify the backup download step has completed or been explicitly acknowledged before irreversible deletion.
  - Consider what happens to active billing subscriptions (auto-cancel on deletion) and minimal non-PII billing/tax invoice retention if legally required once SaaS billing is active.

### Decisions to Confirm Before Building
- Should the archive be generated synchronously (small datasets) or asynchronously as a background job with a time-limited signed download link?
- Should deleting the portfolio also delete the user's Supabase Auth account if they belong to no other organizations, or leave the user account intact?

---

## 2. SaaS Billing, Subscriptions & Owner/Co-Owner Paywall Bypass

**Goal:** Monetize Nexestate via a billing and subscription module that gates SaaS usage behind a paywall, while providing a clean mechanism for the owner and co-owners to bypass the paywall.

### Scope & Considerations
- **Subscription & Paywall Model:**
  - Server-side entitlement check in `apps/api` (NestJS guards/interceptors) as the authoritative paywall boundary; `apps/property-web` (Next.js) mirrors entitlement state for UX/upgrade prompts only.
  - Support plan tiers, trial periods, subscription lifecycle states (`trialing`, `active`, `past_due`, `canceled`, `paused`), and webhook-driven state synchronization from the payment provider (idempotent webhook handling).
  - Align currency/tax handling with Nexestate's defaults (INR / paise integer storage, GST invoicing considerations if selling in India, or multi-currency if global).
- **Owner & Co-Owner Paywall Bypass:**
  - Support an explicit, server-enforced entitlement override (e.g., `billing_exempt` / `complimentary` plan flag or internal allowlist/entitlement table at the organization or owner-account level) checked before external subscription status.
  - Ensure bypass privileges are never controllable by client-side requests or regular signup flows—managed strictly via admin/migration/seed or secured internal configuration.
  - Co-owners invited into an exempt organization (or explicitly flagged co-owner accounts) inherit full access without hitting payment prompts.

### Decisions to Confirm Before Building
- **Payment provider:** Razorpay (India/INR subscriptions, UPI/cards, GST) vs. Stripe vs. Lemon Squeezy / Paddle (Merchant of Record).
- **Billing unit:** Per-organization flat subscription, tiered by property/unit count, or per-seat?
- **Grace period / read-only mode:** Should expired subscriptions lock writes (read-only export access) before full lockout?

---

## 3. Two-Factor Authentication (2FA) — TOTP Authenticator & Phone OTP

**Goal:** Add 2FA to protect user accounts using TOTP authenticator apps (e.g., Google Authenticator, 1Password, Authy) and optionally phone/SMS OTP if a free-tier or zero-cost option is viable.

### Scope & Considerations
- **TOTP / Authenticator App (Primary, Free & Reliable):**
  - Supabase Auth natively supports MFA (`TOTP` factor enrollment, QR code/secret provisioning, verification, and AAL2 assurance level enforcement in JWTs).
  - `apps/api` can enforce `aal2` in auth guards for sensitive operations (login policy if enforced, portfolio hard delete, billing changes, security settings).
  - Include recovery/backup codes or documented recovery flow in case a user loses their authenticator device.
- **Phone / SMS OTP (Conditional on Free Service):**
  - Note: Reliable global/India SMS OTP services (Twilio, MSG91, Vonage, AWS SNS) are generally paid per-SMS; free tiers (e.g., limited trial credits or Firebase Auth's limited free phone auth quota) usually have strict caps, sandbox restrictions, or DLT registration requirements in India.
  - Because TOTP is completely free with no per-message cost or carrier dependency, TOTP should be the primary 2FA method, with phone OTP evaluated separately only if a genuinely free/acceptable provider is selected.

### Decisions to Confirm Before Building
- Should 2FA be optional per user, or mandatory for organization owners and co-owners?
- Do we want step-up 2FA specifically on destructive actions (like Idea #1 hard delete) even during an active session?
- Confirm whether to skip SMS OTP in favor of TOTP + backup codes (or WebAuthn/passkeys, which are also free) given SMS provider costs/DLT rules.

---

## 4. Sentry Error Tracking & Full-Stack Observability

**Goal:** Integrate Sentry across both the NestJS API (`apps/api`) and Next.js web app (`apps/property-web`) for error tracking, performance tracing, and overall operational observability.

### Scope & Considerations
- **Backend (`apps/api` — NestJS):**
  - Integrate `@sentry/nestjs` (and profiling/tracing if needed) with global exception filtering so unhandled 5xx exceptions and relevant operational failures are captured with request correlation IDs and `organization_id` / `user_id` tags (non-PII).
  - Filter out expected client validation errors (4xx like `400`/`401`/`403`/`404`) from noisy error alerts unless explicitly desired.
- **Frontend (`apps/property-web` — Next.js App Router):**
  - Integrate `@sentry/nextjs` covering client-side errors, React Error Boundaries, Server Components, Route Handlers, and middleware/proxy instrumentation.
  - Configure source map uploads in CI/build (while keeping source maps private from end users).
- **Security & Privacy Alignment (per ROADMAP §6):**
  - Scrub sensitive fields (`Authorization` headers, cookies, tokens, passwords, payment secrets, and unnecessary tenant/financial PII) via `beforeSend` / `sendDefaultPii: false`.
  - Respect the repository's exact-version pinning policy (`package.json` without `^` or `~`) when adding Sentry packages.

### Decisions to Confirm Before Building
- Sentry SaaS (free Developer tier vs. Team tier) or self-hosted Sentry?
- Which environments should report to Sentry (`production` + `staging` only, or optional `development` opt-in via DSN)?
- Desired alert routing (email, Slack, Discord) and whether Sentry Session Replay should be enabled or disabled for privacy.

---

## 5. Transactional Email Support & In-App Customer Support Tickets

**Goal:** Add reliable email delivery across auth, onboarding, app notifications, and an in-app customer support page where users can raise issues.

### Scope & Considerations
- **Email Provider & Deliverability:**
  - Configure a transactional email provider (e.g., Resend, Postmark, Amazon SES, or Brevo) with custom domain DNS records (SPF, DKIM, DMARC) so emails do not land in spam.
  - Wire Supabase Auth custom SMTP for auth-originated emails (`forgot password`, password-change security alerts, user invitations, email verification) and a clean backend mail module in `apps/api` for app-driven emails.
- **Core Email Flows:**
  - **Change / Forgot Password:** Password reset links via Supabase Auth plus optional security notification email when a user's password or 2FA settings change.
  - **Invite User:** Organization/staff invitation emails with role assignment and expiring invite tokens.
  - **App Notifications:** Reusable, template-based transactional notification emails (e.g., billing/invoice events, rent/operational alerts if enabled, critical account notices) with rate limiting/deduplication.
  - **In-App Support Issue Submission:** A dedicated Support page in `apps/property-web` where customers can submit bug reports/issues (auto-attaching safe diagnostic context such as `organization_id`, `user_id`, app version, current route, and optional screenshot/description), persisting the ticket in the database and sending an email notification to the founder/support inbox (and confirmation to the customer).

### Decisions to Confirm Before Building
- **Email provider:** Resend / Postmark / AWS SES / Brevo (free tier vs. expected monthly volume)?
- **Support intake destination:** Email-only forwarding to a support inbox, or a lightweight `support_tickets` table in PostgreSQL (which also pairs cleanly with Idea #6 impersonation)?
- **Reply-to / threading:** Should replying to a support notification email reply directly to the customer (`Reply-To: customer@email`)?

---

## 6. Passwordless User Impersonation ("Login As User") for Support Debugging

**Goal:** Allow the platform owner / super-admin to sign in as any user (across any role) without knowing their password to reproduce and debug issues raised via support tickets.

**Implemented (scoped view-as):** migration `018` adds `impersonation_sessions`; `POST /api/v1/admin/impersonations` starts a 30-minute session behind `PlatformAdminGuard`, and `x-impersonation-id` makes the auth guard resolve the request under the customer's workspace without minting a second auth session. The acting admin's TOTP grant still applies, a persistent banner offers one-click exit, and both actor and subject are recorded. Current scope is full access (not read-only) and no customer consent toggle; platform admins, pending/revoked accounts and self-impersonation are rejected.

### Scope & Considerations
- **Strict Access Control & Boundaries:**
  - Restrict impersonation strictly to verified platform super-admin/founder accounts (separate from ordinary organization owners), enforced server-side in `apps/api`—never available to normal tenant users.
  - Prevent privilege escalation or tampering with sensitive security credentials while impersonating (e.g., optionally block password changes, 2FA removal, or portfolio hard-delete while in an impersonation session unless explicitly allowed).
- **Session Mechanics & UX:**
  - Generate a short-lived, explicit impersonation session/token (e.g., via Supabase Admin API / backend-issued scoped session or custom claim `impersonated_by`) without mutating the target user's password.
  - Display a prominent, persistent top banner in `apps/property-web` (`"Impersonating <user> (<role>) — Exit Impersonation"`) with a one-click return to the admin's original session.
- **Auditability & Customer Trust (per ROADMAP §6):**
  - Record immutable audit log entries whenever an impersonation session starts and ends (`admin_user_id`, `target_user_id`, `organization_id`, timestamp, reason/linked support ticket ID, and any mutations performed).
  - Consider requiring a reason or support ticket reference before starting impersonation, and optionally supporting an explicit customer consent toggle ("Allow support access for this ticket") before SaaS launch.

### Decisions to Confirm Before Building
- **Read-only vs. full access during impersonation:** Should impersonation start in read-only debug mode or allow full role actions to reproduce write-path bugs?
- **Consent & visibility:** Should customers see a toggle on the Support ticket form ("Grant temporary support access") or be notified when support accesses their account?
- **Session TTL:** How long should an impersonation session remain valid before auto-expiring (e.g., 15–30 minutes)?

---

## 7. Vouch-Only Signup Approval & Superadmin Accept / Revoke Gate

**Goal:** Prevent unauthorized signups from provisioning organizations or consuming database/storage quota (especially on the Supabase Free tier) by requiring explicit superadmin approval (`accept` / `revoke`) before and even after the SaaS paywall launches.

### Scope & Considerations
- **Stop Auto-Provisioning on Signup (Critical Gap Today):**
  - Currently, `OrganizationsService.resolveUserWorkspace` (`apps/api/src/organizations/organizations.service.ts`) automatically calls `ensureOwnerMember` on a new user's first authenticated API call if they have no workspace or pending org invitation, creating a live `organizations` row and `active` owner membership.
  - Replace/gate that auto-provisioning path with an explicit approval/enrollment check so an unapproved Supabase Auth user cannot create an organization or write any domain records.
- **Superadmin Accept / Revoke Lifecycle:**
  - Introduce a platform-level access gate (e.g., an `account_approvals` / `platform_allowlist` table or `organizations.approval_status` + `organization_members.status` with states `pending`, `approved`/`active`, `revoked`/`suspended`).
  - **Pre-approval (Waitlist / Pending):** New signups (email or OAuth) land on a "Pending Approval" screen (`apps/property-web`) with zero workspace provisioning; API requests return `403 Forbidden` (`ACCOUNT_PENDING_APPROVAL`).
  - **Superadmin Accept:** Superadmin reviews pending requests in an internal admin view (or CLI/admin endpoint) and approves the user (optionally assigning a complimentary/bypass flag from Idea #2 or a trial plan), which provisions their organization and sends an approval email (Idea #5).
  - **Superadmin Revoke:** Superadmin can revoke access at any time (`revoked` / `suspended` status, optionally revoking Supabase refresh sessions via Admin API), immediately blocking all API reads/writes and file uploads without deleting audit history—or pairing with Idea #1 for full cleanup.
  - **Staff Invites Compatibility:** Users invited into an already-approved organization via `organization_invitations` should still be able to accept their invite without needing separate owner-level approval (or follow org-owner invite rules).
- **Supabase Auth Hardening (Defense in Depth):**
  - Optionally disable open public signups in Supabase Auth (`Enable email signup` off / invite-only via `supabase.auth.admin.inviteUserByEmail`) or use a Supabase Auth Before-User-Created Hook / Postgres trigger to reject un-vouched signups before rows even hit `auth.users`.
  - Keep a lightweight public "Request Access / Waitlist" form if you want people to apply without creating `auth.users` or `organizations` records upfront.
- **Post-Paywall Continuity:**
  - Keep a configurable mode flag (e.g., `SIGNUP_GATE_MODE = 'approval_required' | 'invite_only' | 'open_with_paywall'`) so the same superadmin revoke capability remains active after paid self-serve SaaS opens (useful for abuse prevention, manual enterprise onboarding, and complimentary vouching).

### Decisions to Confirm Before Building
- **Waitlist vs. Auth-first:** Do you want unknown users blocked *before* `auth.users` creation (waitlist form + superadmin sends invite), or allowed to create a Supabase Auth account that stays locked in `pending` until you click Accept?
- **Auto-cleanup of rejected/unapproved users:** Should rejected or stale `pending` requests be purged automatically after N days to keep `auth.users` clean?
- **Co-owners & staff:** Should superadmin approval apply only to new organization owners, while approved owners can still invite their own staff?
