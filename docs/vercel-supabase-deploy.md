# Deploying Nexestate to Vercel + Supabase (Free tier)

Four Vercel projects (`apps/api`, `apps/property-web`, `apps/pos-web`, `apps/pms-web`) backed by one Supabase project.

If you host the API container on Render Free or Railway Free instead (with GitHub Actions replacing Vercel Cron), see [`render-railway-deploy.md`](./render-railway-deploy.md).

## 1. Supabase Free tier settings

1. Create a Supabase project. Pick the region closest to your users; the API
   function region in `apps/api/vercel.json` must match it (`hnd1` for Tokyo,
   `bom1` for Mumbai, `iad1` for US East, etc.).
2. From **Connect**, copy two strings:
   - **Transaction pooler** (port `6543`) — runtime `DATABASE_URL`. This is the
     only pooler mode suitable for Vercel serverless functions.
   - **Session pooler** (port `5432`) or **Direct** connection — `MIGRATION_DATABASE_URL`.
     Migrations use advisory locks and DDL, which need a real session.
3. On the Free plan the shared pooler has a small backend pool (commonly 15).
   Keep `DATABASE_POOL_MAX=1` on Vercel: each warm function instance then holds
   one connection, and Supabase multiplexes it across requests.
4. Every tenant query runs in a transaction with
   `set_config('app.current_organization_id', ..., true)`. This is required for
   transaction pooling — session-level `SET` would be lost between statements.
5. The API connects as a non-superuser role so RLS is enforced. The role name
   is `APP_DB_ROLE` (default `nexestate_app`), matching migration 002; the
   shared pooler username for a custom role is `<APP_DB_ROLE>.<PROJECT-REF>`.
   Set its password with `APP_DB_PASSWORD` **before** serving traffic; the
   value committed in `.env.example` is public and must be changed.

## 2. Apply migrations

From the repository root:

```bash
MIGRATION_DATABASE_URL="postgresql://postgres.<REF>:<DB_PASSWORD>@<POOLER_HOST>:5432/postgres?sslmode=require" \
APP_DB_ROLE="nexestate_app" \
APP_DB_PASSWORD="<STRONG_APP_ROLE_PASSWORD>" \
pnpm db:migrate && \
pnpm db:set-role-password && \
pnpm db:status
```

`db:migrate` applies every pending migration in `apps/api/migrations/` in
order (tracked in `schema_migrations` with checksums — never re-run an applied
migration file by hand, see the warning in `027_dual_product_plans.sql`);
`db:set-role-password` rotates `APP_DB_ROLE`
using `APP_DB_PASSWORD`. `APP_DB_ROLE` must match the role created by migration
002 — changing it does not rename an existing role. Re-run
`db:set-role-password` whenever the password changes. Do **not** use a
transaction-pooler URL for migrations.

**Deploy ordering matters:** apply migrations *before* deploying code that
reads new columns. Since 027, the API reads `organizations.property_plan` /
`pos_plan` on every quota check — deploying that code ahead of the migration
fails quota queries (no rollback risk the other way: previous code ignores
the new columns).

## 3. Backend environment variables

All values have in-code defaults; the app starts without them, but production
must set the database and auth values.

| Variable                           | Default                       | Production value                                                                                                                              |
| ---------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                         | `development`                 | `production`                                                                                                                                  |
| `VERCEL`                           | unset                         | `1`                                                                                                                                           |
| `PORT`                             | `4000`                        | Vercel injects its own port                                                                                                                   |
| `PROJECT_NAME`                     | `nexestate`                   | optional                                                                                                                                      |
| `API_PREFIX`                       | `api`                         | keep                                                                                                                                          |
| `BODY_LIMIT`                       | `10mb`                        | keep for CSV imports                                                                                                                          |
| `APP_URL`                          | `http://localhost:3000`       | exact public web origin, e.g. `https://nexestate.example.com`; used for invite/confirmation links when a request has no allowed `Origin`      |
| `CORS_ORIGINS`                     | `http://localhost:3000`       | exact web origin(s), comma-separated                                                                                                          |
| `CORS_ALLOW_CREDENTIALS`           | `true`                        | `true` (auth uses Bearer tokens)                                                                                                              |
| `DATABASE_URL`                     | local OrbStack URL            | transaction pooler URL, `sslmode=require`, user `nexestate_app.<REF>`                                                                         |
| `DIRECT_URL`                       | local OrbStack URL            | session/direct URL (migration fallback)                                                                                                       |
| `MIGRATION_DATABASE_URL`           | `DIRECT_URL`                  | session/direct URL                                                                                                                            |
| `MIGRATION_LOCK_TIMEOUT`           | `5s`                          | keep                                                                                                                                          |
| `APP_DB_ROLE`                      | `nexestate_app`               | role rotated by `db:set-role-password`; must match migration 002                                                                              |
| `APP_DB_PASSWORD`                  | `nexestate_app`               | strong secret; used by `db:set-role-password`. Production startup rejects this default inside `DATABASE_URL` and the script refuses to set it |
| `DATABASE_SSL`                     | inferred                      | `true`                                                                                                                                        |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | `false`                       | `true` only together with `DATABASE_SSL_ROOT_CERT`                                                                                            |
| `DATABASE_SSL_ROOT_CERT`           | unset                         | path to the CA downloaded from Database settings                                                                                              |
| `DATABASE_POOL_MAX`                | `1` on Vercel, `10` otherwise | `1`                                                                                                                                           |
| `DATABASE_CONNECTION_TIMEOUT_MS`   | `8000`                        | keep                                                                                                                                          |
| `DATABASE_IDLE_TIMEOUT_MS`         | `10000` on Vercel             | keep                                                                                                                                          |
| `SUPABASE_URL`                     | empty                         | `https://<REF>.supabase.co`                                                                                                                   |
| `SUPABASE_AUTH_ENABLED`            | derived from URL              | `true`                                                                                                                                        |
| `SUPABASE_JWT_AUDIENCE`            | `authenticated`               | `authenticated`                                                                                                                               |
| `SUPABASE_JWT_ALGORITHMS`          | `ES256,RS256`                 | keep                                                                                                                                          |
| `SUPABASE_JWKS_URL`                | derived                       | leave unset                                                                                                                                   |
| `SUPABASE_JWT_ISSUER`              | derived                       | expected `iss` (`https://<REF>.supabase.co/auth/v1`); set only for a custom auth domain                                                       |
| `SUPABASE_SECRET_KEY`              | empty                         | optional server-side `sb_secret_...` key for invite emails; also required to verify `PLATFORM_ADMIN_EMAILS` in production                                   |
| `SIGNUP_GATE_MODE`                 | `approval_required`           | `approval_required` / `invite_only` / `open_with_paywall`                                                                                     |
| `PLATFORM_ADMIN_USER_IDS`          | empty                         | preferred platform-admin allowlist (comma-separated Supabase user IDs)                                                                        |
| `PLATFORM_ADMIN_EMAILS`            | empty                         | comma-separated emails; production boot requires `SUPABASE_URL` + `SUPABASE_SECRET_KEY` so ownership can be verified                          |
| `TWO_FACTOR_SECRET`                | dev fallback                  | required in production: long random value used to encrypt TOTP secrets and sign 2FA grants                                                    |
| `COOKIE_SECRET`                    | dev fallback                  | required in production: long random value used to sign cookies                                                                                |
| `PII_ENCRYPTION_KEY`               | dev fallback                  | required in production: long random value used to encrypt government ID proof numbers; keep stable or existing IDs become unreadable          |
| `PII_KEY_VERSION`                  | `1`                           | integer key-version tag written with encrypted ID proof rows                                                                                  |
| `TWO_FACTOR_ISSUER`                | `Nexestate`                   | label shown in authenticator apps                                                                                                             |
| `TWO_FACTOR_GRANT_TTL_SECONDS`     | `43200`                       | lifetime of the signed post-2FA grant (12 hours)                                                                                              |
| `SENTRY_DSN`                       | empty                         | optional Sentry DSN (SaaS or self-hosted); empty disables reporting                                                                           |
| `SENTRY_ENABLED`                   | `true`                        | `false` disables reporting even with a DSN                                                                                                    |
| `SENTRY_TRACES_SAMPLE_RATE`        | `0.1`                         | optional `0`–`1` APM sample rate                                                                                                              |
| `SENTRY_ERRORS_SAMPLE_RATE`        | `1.0`                         | optional `0`–`1` error sample rate; `1.0` reports every exception                                                                             |
| `SENTRY_ENVIRONMENT`               | auto                          | set explicitly for `staging` when Vercel env detection is not enough                                                                          |
| `BREVO_API_KEY`                  | empty                         | transactional mail (`MailService`); empty = mail logged+skipped. Sender must be verified in Brevo                                              |
| `MAIL_FROM_EMAIL`                | empty                         | verified Brevo sender address (single email works pre-domain)                                                                                    |
| `MAIL_FROM_NAME`                 | `Nexestate`                   | display name for transactional mail                                                                                                              |
| `MAIL_REPLY_TO_EMAIL`            | empty                         | optional Reply-To for transactional mail                                                                                                          |
| `CRON_SECRET`                    | empty                         | bearer secret for `POST /internal/jobs/run` (Vercel Cron sends it automatically when set); empty = admin-JWT-only job triggers                 |

Tenant identity is derived from `app_metadata` or the verified JWT subject —
never from user-editable `user_metadata`.

Rate limiting (`THROTTLE_ENABLED` / `THROTTLE_TTL_MS` / `THROTTLE_LIMIT`) is an
in-memory fixed window per instance, keyed by route and normalized client IP
(IPv6 collapses to its /64). `X-Forwarded-For` is honored only when the
immediate peer is a loopback/private reverse proxy, so a directly connected
client cannot pick its own bucket. Keep platform/WAF rate limits as the outer
bound across instances.

## 4. Deploy backend

1. Vercel project root: `apps/api`. Framework preset: **Other** (`vercel.json` sets `framework: null`).
2. Enable **Include source files outside of the Root Directory in the Build Step**
   for the pnpm workspace.
3. Add the environment variables above, then deploy.
   The API build runs `scripts/check-runtime-boot.mjs`, which imports the real
   serverless entry with `require(esm)` disabled. A failure here means the
   installed dependency tree cannot start on the Vercel Node runtime and the
   build stops before deployment.
4. Verify `https://<api-domain>/api/v1/health` returns
   `{"status":"ok","details":{"database":{"status":"up"}}}`. A dead database
   returns HTTP 503.

## 5. Deploy frontend

Vercel project root: `apps/property-web`, framework **Next.js**, same "include outside
root" setting. The root directory is a **remote project setting** — it cannot be set in
`vercel.json`. If the folder is renamed, update **Settings → Build and Deployment → Root
Directory** in the Vercel dashboard and redeploy, or the build will look for a path that
no longer exists. The "Include source files outside of the Root Directory in the Build
Step" option must stay enabled so the `packages/*` workspace dependencies are available.

| Variable                                | Value                                                          |
| --------------------------------------- | -------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`                   | `https://<api-domain>` (no trailing slash)                     |
| `NEXT_PUBLIC_APP_URL`                   | `https://<web-domain>`                                         |
| `NEXT_PUBLIC_POS_URL`                   | `https://<pos-web-domain>` (no trailing slash)                 |
| `NEXT_PUBLIC_PMS_URL`                   | `https://<pms-web-domain>` (no trailing slash)                 |
| `NEXT_PUBLIC_SUPABASE_URL`              | `https://<REF>.supabase.co`                                    |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | publishable/anon key (never `sb_secret_...` or `service_role`) |
| `NEXT_PUBLIC_SENTRY_DSN`                | empty                                                          | optional browser SDK DSN; empty disables browser reporting                    |
| `NEXT_PUBLIC_SENTRY_ENABLED`            | `true`                                                         | `false` disables the browser SDK even with a DSN                              |
| `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | `0.1`                                                          | optional `0`–`1` browser APM sample rate                                      |
| `NEXT_PUBLIC_SENTRY_ERRORS_SAMPLE_RATE` | `1.0`                                                          | optional `0`–`1` browser error sample rate                                    |
| `SENTRY_DSN`                            | empty                                                          | optional server/edge DSN for Server Components, Route Handlers and `proxy.ts` |
| `SENTRY_ENABLED`                        | `true`                                                         | `false` disables the server/edge SDK even with a DSN                          |
| `SENTRY_TRACES_SAMPLE_RATE`             | `0.1`                                                          | optional `0`–`1` server/edge APM sample rate                                  |
| `SENTRY_ERRORS_SAMPLE_RATE`             | `1.0`                                                          | optional `0`–`1` server/edge error sample rate                                |
| `SENTRY_ORG`                            | empty                                                          | enables web source-map upload at build (needs project + token below)          |
| `SENTRY_PROJECT`                        | empty                                                          | web Sentry project slug for source-map upload                                 |
| `SENTRY_AUTH_TOKEN`                     | empty                                                          | Sensitive. Release-upload token; builds skip upload when unset                |

`NEXT_PUBLIC_*` values are baked into the browser bundle at build time.
Web source maps upload during the Vercel build when `SENTRY_ORG` +
`SENTRY_PROJECT` + `SENTRY_AUTH_TOKEN` are set (see `docs/observability.md`);
deployment does not require them. Set `SENTRY_ENVIRONMENT=production` in both
Vercel projects so events are not labelled `development`.

### POS web project (`apps/pos-web`)

Vercel project `nexestate-pos-web` uses root directory `apps/pos-web` with
**Include source files outside of the Root Directory** enabled (same pnpm
workspace requirement). Copy the property-web public values for
`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and use:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://nexestate-eta.vercel.app` |
| `NEXT_PUBLIC_APP_URL` | `https://nexestate-pos-web.vercel.app` |
| `NEXT_PUBLIC_SITE_URL` | `https://nexestate-pos-web.vercel.app` |
| `NEXT_PUBLIC_PROPERTY_URL` | `https://<web-domain>` (property-web domain, no trailing slash) |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` | Sentry project `nexestate-pos-web` DSN |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | `christopher-paul` / `nexestate-pos-web` / Sensitive release token |
| `SENTRY_ENVIRONMENT` | `production` (Production), `preview` (Preview) |

Also add `https://nexestate-pos-web.vercel.app` to the API `CORS_ORIGINS` and
register `https://nexestate-pos-web.vercel.app/auth/callback` in Supabase Auth
→ URL Configuration → Redirect URLs.

### PMS web project (`apps/pms-web`)

Vercel project `nexestate-pms-web` uses root directory `apps/pms-web` with
**Include source files outside of the Root Directory** enabled (same pnpm
workspace requirement). Copy the property-web public values for
`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and use:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | `https://nexestate-eta.vercel.app` |
| `NEXT_PUBLIC_APP_URL` | `https://nexestate-pms-web.vercel.app` |
| `NEXT_PUBLIC_SITE_URL` | `https://nexestate-pms-web.vercel.app` |
| `NEXT_PUBLIC_PROPERTY_URL` | `https://<web-domain>` (property-web domain, no trailing slash) |
| `NEXT_PUBLIC_POS_URL` | `https://<pos-web-domain>` (no trailing slash) |
| `NEXT_PUBLIC_PMS_URL` | `https://nexestate-pms-web.vercel.app` (no trailing slash) |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` | Sentry project `nexestate-pms-web` DSN |
| `SENTRY_ORG` / `SENTRY_PROJECT` / `SENTRY_AUTH_TOKEN` | `christopher-paul` / `nexestate-pms-web` / Sensitive release token |
| `SENTRY_ENVIRONMENT` | `production` (Production), `preview` (Preview) |

Also add `https://nexestate-pms-web.vercel.app` to the API `CORS_ORIGINS` and
register `https://nexestate-pms-web.vercel.app/auth/callback` in Supabase Auth
→ URL Configuration → Redirect URLs.

`/lodge` and `/dormitory` are retired from `apps/property-web`; Lodge and
Dormitory (and Hotel) run only in the standalone PMS app with zero property
hierarchy setup. Set `NEXT_PUBLIC_PMS_URL` on the property-web project too so
navigation links open the PMS deployment and legacy `/lodge` / `/dormitory`
URLs redirect there.

## 6. Post-deploy

1. Set the API's `CORS_ORIGINS` to the exact web URL and redeploy the API.
2. Supabase **Authentication → URL Configuration**: Site URL and redirect URLs
   pointing at the web domain.
3. Sign in and confirm the dashboard shows live data.
4. Run `pnpm test:e2e` against a dedicated test database only — the suites create
   and delete organizations and run serially with a one-connection pool. The e2e
   config refuses non-local database hosts (`apps/api/test/e2e-db-guard.ts`);
   set `TEST_E2E_ALLOW_REMOTE_DB=true` only for a dedicated staging database.

## 7. Backups

The Free tier has no point-in-time recovery, so schedule external dumps from day
one and run a restore drill before onboarding real customers. See
[backups and restore drills](./backups.md).
