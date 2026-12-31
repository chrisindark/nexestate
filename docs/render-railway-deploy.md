# Deploying the API on Render or Railway (Free tier)

`apps/property-web` and `apps/pos-web` stay on Vercel; only the NestJS API
moves to a container host. Supabase (PostgreSQL + Auth) is unchanged. Render
Free and Railway Free do **not** include free cron jobs, so scheduled API jobs
run from GitHub Actions via
[`.github/workflows/scheduled-jobs.yml`](../.github/workflows/scheduled-jobs.yml).

The Vercel + Supabase deployment is documented in
[`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md). You can also run
the whole API as a container locally or elsewhere; see [`docker.md`](./docker.md).

## 1. Free-tier limits to plan around

| Limit | Render Free | Railway Free |
| --- | --- | --- |
| Compute allowance | Shared 750 instance-hours/month across all free services | Small usage credit (`$1/month` at time of writing) |
| Idle behaviour | Free web service spins down after 15 minutes without traffic | Usage-based; stop or upgrade when the credit runs out |
| Cold start | Tens of seconds (about 50s) on first request after sleep | Container start time on the first request |
| Cron scheduler | Paid feature only | Not included on the free allowance |

A single Render free web service running 24/7 consumes roughly 730 of the 750
shared hours, so do not add a second free service to the same account. The
workflow uses `curl --retry 2 --retry-delay 15 --max-time 90` to tolerate the
first-request cold start.

The Supabase Free shared pooler has a small backend pool (commonly 15). A
long-lived API container must not exhaust it: the blueprint sets
`DATABASE_POOL_MAX=3` and `DATABASE_IDLE_TIMEOUT_MS=15000`. Health checks use
`/api/v1/health/live` (database-free liveness), never the database readiness
probe, so a cold or saturated database does not restart-loop the container.

## 2. Supabase connection strings and migrations

Follow [`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md) sections 1
and 2 for the Supabase settings. In short:

- `DATABASE_URL` — **transaction pooler** on port `6543`, user
  `nexestate_app.<PROJECT-REF>`, `sslmode=require`.
- `MIGRATION_DATABASE_URL` — **session pooler** or **direct** URL on port
  `5432`; used only for migrations and `pnpm db:set-role-password`.
- Apply pending migrations **before** deploying code that expects new columns.

```bash
MIGRATION_DATABASE_URL="postgresql://postgres.<REF>:<DB_PASSWORD>@<POOLER_HOST>:5432/postgres?sslmode=require" \
APP_DB_ROLE="nexestate_app" \
APP_DB_PASSWORD="<STRONG_APP_ROLE_PASSWORD>" \
pnpm db:migrate && \
pnpm db:set-role-password && \
pnpm db:status
```

## 3. Render Blueprint

The repository root contains [`render.yaml`](../render.yaml), which defines a
single free Docker web service `nexestate-api`:

- `runtime: docker`, `dockerfilePath: ./apps/api/Dockerfile`, `dockerContext: .`
- `plan: free`, `branch: staging`
- `healthCheckPath: /api/v1/health/live`
- `DATABASE_POOL_MAX=3`, `DATABASE_IDLE_TIMEOUT_MS=15000`, `NODE_ENV=production`,
  `SWAGGER_ENABLED=false`, `THROTTLE_ENABLED=true`

Steps:

1. Point `branch` in `render.yaml` at the branch you deploy (`main`/`master`
   for production, `staging` for staging).
2. Create a new Render **Blueprint** from the repository; Render reads
   `render.yaml` and creates the web service.
3. Fill in the `sync: false` environment variables in the Render dashboard:
   `DATABASE_URL`, `SUPABASE_URL`, `CORS_ORIGINS`, `APP_URL`,
   `COOKIE_SECRET`, `TWO_FACTOR_SECRET`, `PII_ENCRYPTION_KEY`, `CRON_SECRET`,
   `SUPABASE_SECRET_KEY`, `BREVO_API_KEY`, `MAIL_FROM_EMAIL`, and optional
   `REDIS_URL`. The full variable reference is in
   [`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md) section 3; keep
   `DATABASE_POOL_MAX=3` rather than the Vercel value of `1`.
4. Deploy and copy the service URL (for example
   `https://nexestate-api.onrender.com`). It is the `API_BASE_URL` for GitHub
   Actions and the frontend `NEXT_PUBLIC_API_URL` below.

Render runs the image's `CMD ["node", "dist/main.js"]`. Migrations are applied
separately from step 2 (or as a pre-deploy command after migrating once).

## 4. Railway

Railway has deprecated its legacy `railway.json` Config-as-Code flow in favour
of Railway IaC/dashboard configuration. This repository's
[`railway.json`](../railway.json) is kept only as a legacy fallback describing
the Dockerfile builder (`apps/api/Dockerfile`) and health check
(`/api/v1/health/live`); configure a new service from the dashboard or with
Railway's IaC tooling instead of relying on `railway.json` being applied.

1. Create a Railway project and deploy the API service from this repository.
2. In **Settings → Build**, choose the **Dockerfile** builder and set the
   Dockerfile path to `apps/api/Dockerfile` with the repository root as build
   context. Railway injects `PORT`; the API already reads it.
3. In **Settings → Deploy**, set the health check path to
   `/api/v1/health/live` and restart policy to on-failure with max 3 retries.
4. Add the same environment variables as Render, including
   `DATABASE_POOL_MAX=3`, `DATABASE_IDLE_TIMEOUT_MS=15000`,
   `NODE_ENV=production`, `DATABASE_URL`, `SUPABASE_URL`, `CORS_ORIGINS`,
   `APP_URL`, `COOKIE_SECRET`, `TWO_FACTOR_SECRET`, `PII_ENCRYPTION_KEY`,
   `CRON_SECRET`, `SUPABASE_SECRET_KEY`, `BREVO_API_KEY`, and
   `MAIL_FROM_EMAIL`.
5. Generate a public domain (or attach a custom domain) and use its HTTPS URL
   as `API_BASE_URL` and `NEXT_PUBLIC_API_URL`. Railway's `$1/month` credit is
   exhausted quickly by an always-on API container; monitor usage or upgrade
   the plan if the service stops.

## 5. Reconnect `property-web` and `pos-web` on Vercel

Both Next.js projects stay on Vercel (see
[`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md) section 5).

1. In each Vercel project, set `NEXT_PUBLIC_API_URL` to the Render/Railway API
   origin with **no trailing slash**, for example
   `https://nexestate-api.onrender.com`.
2. `NEXT_PUBLIC_*` values are inlined at build time — **redeploy** both
   `property-web` and `pos-web` after changing `NEXT_PUBLIC_API_URL`.
3. On the Render/Railway API, set `CORS_ORIGINS` to the exact `property-web`
   and `pos-web` Vercel origins (comma-separated) and `APP_URL` to the
   property-web origin, then redeploy the API.
4. Keep Supabase Auth redirect URLs pointing at the Vercel frontends
   (`https://<pos-web-domain>/auth/callback`, etc.).

## 6. GitHub Actions cron setup

`.github/workflows/scheduled-jobs.yml` replaces the two Vercel Cron entries in
[`apps/api/vercel.json`](../apps/api/vercel.json) when the API is not on Vercel:

- `notifications-sweep` at `0 3 * * *` (03:00 UTC daily)
- `dorm-recurring-billing` at `15 3 * * *` (03:15 UTC daily)

It also supports manual runs via `workflow_dispatch` with `jobName` set to
`all`, `notifications-sweep`, or `dorm-recurring-billing`.

In GitHub: **Settings → Secrets and variables → Actions**:

| Name | Type | Value |
| --- | --- | --- |
| `API_BASE_URL` | Repository variable | API origin, e.g. `https://nexestate-api.onrender.com` (no trailing slash) |
| `CRON_SECRET` | Repository secret | Same value as the API's `CRON_SECRET` env var |

When `API_BASE_URL` is unset, the workflow logs a notice and exits successfully
so forks, staging, and CI do not fail red. When it is set, each job is sent as:

```http
POST /api/v1/internal/jobs/run
Authorization: Bearer <CRON_SECRET>
Content-Type: application/json

{"jobName":"notifications-sweep"}
```

This matches `InternalJobsController` (`POST /internal/jobs/run` under the
`api/v1` prefix) and `InternalJobGuard` (`CRON_SECRET` via `Authorization:
Bearer` or `x-cron-secret`). The request uses
`curl --fail-with-body --retry 2 --retry-delay 15 --max-time 90` to cover cold
starts. If you keep the API on Vercel, leave `API_BASE_URL` unset and keep the
`crons` entries in `apps/api/vercel.json`.

## 7. Verify with curl

```bash
# Liveness (Render/Railway health check; 200 even during a brief DB blip)
curl -sf https://<api-domain>/api/v1/health/live

# Readiness (database up; HTTP 503 when unreachable)
curl -sf https://<api-domain>/api/v1/health | jq

# Trigger a job exactly like the GitHub Actions workflow
curl -sS --fail-with-body --retry 2 --retry-delay 15 --max-time 90 \
  -X POST "https://<api-domain>/api/v1/internal/jobs/run" \
  -H "Authorization: Bearer $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"jobName":"notifications-sweep"}'

# Inspect recent job runs
curl -sS "https://<api-domain>/api/v1/internal/jobs" \
  -H "Authorization: Bearer $CRON_SECRET" | jq

# Run the workflow manually from the GitHub CLI
gh workflow run scheduled-jobs.yml -f jobName=notifications-sweep
```

The job endpoint returns HTTP 200 even when an individual job fails; inspect
`results[].status` in the response and the audit rows returned by
`GET /api/v1/internal/jobs`. See
[`observability.md`](./observability.md) for job semantics and idempotency.
