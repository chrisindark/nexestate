# Security Policy

Nexestate handles multi-organization property, tenant, lease, financial, and
POS data backed by Supabase Auth and PostgreSQL Row-Level Security (RLS). Please
do not report vulnerabilities in public issues.

## Reporting a vulnerability

Use **GitHub Private Vulnerability Reporting** (the "Report a vulnerability"
button on the repository's Security tab). If that is unavailable, open a
minimal public issue asking the maintainers to enable a private channel —
include no details about the vulnerability itself.

Please include:

- A reproduction path (endpoints, request bodies/headers, config flags).
- The affected version/commit.
- Any log excerpts — **redact JWTs, database URLs, Supabase secret keys,
  `APP_DB_PASSWORD`, and tenant/PII data** before attaching them.

## Response expectations

- Acknowledgment within 72 hours of a report.
- Triage and, for accepted issues, a fix or mitigation on a best-effort
  timeline; coordinated disclosure once a fix ships.

## Security-relevant invariants (report deviations)

Regressions against these properties are security bugs:

- PostgreSQL RLS applies to every tenant-scoped table; the runtime API connects
  as the non-superuser `APP_DB_ROLE` (`nexestate_app`), never as `postgres`.
- Every tenant query executes inside a transaction setting
  `set_config('app.current_organization_id', ..., true)` for transaction-pooler
  safety.
- Tenant/organization identity is derived server-side from verified JWT
  `app_metadata` or database membership — never from user-editable
  `user_metadata` or unverified request headers.
- `SUPABASE_SECRET_KEY`, `DATABASE_URL`, `MIGRATION_DATABASE_URL`, and
  `APP_DB_PASSWORD` are server-only and must never be prefixed with
  `NEXT_PUBLIC_` or shipped to the client bundle.
- `APP_DB_PASSWORD` must be rotated away from local defaults before production
  deployment (`pnpm db:set-role-password`).
