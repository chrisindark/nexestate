# Observability: Sentry + uptime monitoring

Zero-budget setup (decisions 2026-12-12; Vercel envs, alerts, and all three
app monitors completed 2026-12-24): Sentry SaaS free tier for errors,
email-only alerts, web-only source maps for now, UptimeRobot free for uptime.

## Structured logging (API)

The NestJS API writes one JSON object per log line via `JsonLogger`
(`apps/api/src/common/json-logger.ts`), wired in `createConfiguredApp()` with
Nest log buffering enabled so startup logs are structured too. Each line
includes `timestamp`, `level`, `service`, `environment`, `context`, `message`,
request `correlationId`, `method`, `path`, `userId`, `organizationId`,
`actorUserId`/impersonation fields when present, plus sanitized structured
metadata (HTTP requests include `event=http_request`, `statusCode`, and
`durationMs`). Sensitive metadata keys (`authorization`, `cookie`, `password`,
`secret`, `token`, `apiKey`, etc.) are replaced with `[REDACTED]`; errors keep
their stack separately. `LOG_LEVEL` (default `info`; set `debug` for verbose
output) controls the threshold. Info/warn writes to stdout; error/fatal writes
to stderr. Sentry remains the error/APM sink; JSON logs are for Vercel/container
log collection.

## Sentry projects

Three projects in the same Sentry org (`christopher-paul`; DSNs already
configured in `apps/api/.env`, `apps/property-web/.env`, and Vercel):

| Project | DSN env | Captures |
| --- | --- | --- |
| API (`nexestate-api`) | `SENTRY_DSN` in `apps/api` | NestJS API 5xx + handled service failures |
| Web (`nexestate-property-web`) | `NEXT_PUBLIC_SENTRY_DSN` (+ server `SENTRY_DSN`) in `apps/property-web` | Browser, Server Components, edge, `proxy.ts`, error boundaries |
| POS (`nexestate-pos-web`) | `NEXT_PUBLIC_SENTRY_DSN` (+ server `SENTRY_DSN`) in `apps/pos-web` | Browser, Server Components, edge, `proxy.ts`, error boundaries |

PII collection is disabled in every SDK init (no user info, cookies, headers,
bodies, query params, or DB query data; `scrubSentryEvent` redacts further).
Session Replay stays off. Environments: `production` in Vercel Production,
`preview` in Vercel Preview, `development` from local machines/docker
(`SENTRY_ENVIRONMENT` set explicitly in Vercel envs for all three projects).

Quota watch: free tier is ~5k errors/mo. `SENTRY_TRACES_SAMPLE_RATE=0.1` also
consumes performance quota — review usage in Sentry after a week of real
traffic and lower/disable traces in the Vercel envs if it dominates (founder
decision, env-only change).

Smoke test (2026-12-12): a manually captured exception from the local docker
stack (`P0.1 observability smoke test`, event `bf9b30ead38649edb5f203a155f3bd6e`)
landed in the API project tagged `development` — flow verified end-to-end.

## Alert rules (live, email only)

Configured 2026-12-24 in **each** of the three Sentry projects as issue-stream
workflows (Monitors → Alerts in the current Sentry UI):

1. **New issue (instant email)** — trigger *A new issue is created*
   (`first_seen_event`) → email to `chrisindark.notafraid@gmail.com`
2. **Regression (instant email)** — trigger *A resolved issue regresses*
   (`regression_event`) → email to `chrisindark.notafraid@gmail.com`

The default *Send a notification for high priority issues* workflow stays
enabled in each project. Optional later: a spike rule (*issue frequency* >
10 events / 10 min) once traffic exists; skip for now to keep the inbox quiet.
No Slack/Discord by decision (2026-12-12): email only, instant per new issue.

## Source maps (web apps)

`apps/property-web/next.config.ts` and `apps/pos-web/next.config.ts` wrap the
config in `withSentryConfig` from `@sentry/nextjs/config` (the `./config`
subpath is required in v11 — the main entry does not export it at runtime).
Upload runs at build time and is **skipped gracefully** when the three env
vars are absent, so local/CI builds without them still pass (verified
2026-12-12).

Vercel envs (Production + Preview) are configured on both web projects:

| Vercel project | `SENTRY_ORG` | `SENTRY_PROJECT` | `SENTRY_ENVIRONMENT` |
| --- | --- | --- | --- |
| `nexestate-web` | `christopher-paul` | `nexestate-property-web` | `production` / `preview` |
| `nexestate-pos-web` | `christopher-paul` | `nexestate-pos-web` | `production` / `preview` |

`SENTRY_AUTH_TOKEN` (Sensitive) is set on both web projects plus
`nexestate-api` from the personal token `nexestate-vercel-sourcemaps`
(scopes `org:read`, `project:read`, `project:releases`, `project:write`).
Redeploys on 2026-12-24 logged *Successfully uploaded source maps to Sentry*
for both `nexestate-web` and `nexestate-pos-web`; stack traces resolve to
TypeScript sources.

API source maps are deferred (Nest output is unminified and readable); the API
Vercel project still carries `SENTRY_ORG`/`SENTRY_PROJECT`/`SENTRY_AUTH_TOKEN`
for release metadata if that changes later.

## Uptime monitoring (UptimeRobot, free)

Three monitors with 5-minute interval and email alert contact
`chrisindark.notafraid@gmail.com`:

| Monitor | URL | Expect | Monitor ID |
| --- | --- | --- | --- |
| Web app | `https://nexestate-web.vercel.app/` | HTTP 200 | `805000215` |
| POS web | `https://nexestate-pos-web.vercel.app/` | HTTP 200 | `805151117` |
| API health | `https://nexestate-eta.vercel.app/api/v1/health` | HTTP 200, `database: up` | `805000206` |

Notes: each app (property web, POS web) and the shared API have independent
monitors, so a POS outage does not page as a property outage and vice versa.
Alert routing stays email-only by decision; status-page decision is deferred
until paying customers exist.

## Scheduled / Background Jobs (P1.6)

Nexestate runs on Vercel free-tier serverless functions with no always-on worker
process and no Redis queue. Scheduled and async jobs execute through
`JobRunnerService` (`apps/api/src/jobs/job-runner.service.ts`), backed by the
`public.jobs` audit table (`025_jobs.sql`, unique `idempotency_key` deduplication,
`Asia/Kolkata` daily keys by default).

- **Endpoint:** `POST /api/v1/internal/jobs/run` (also `GET /api/v1/internal/jobs/run`
  for Vercel Cron native `GET` invocations) and `GET /api/v1/internal/jobs` for
  recent run history.
- **Auth:** `CRON_SECRET` env var (send via `Authorization: Bearer <CRON_SECRET>`
  or `x-cron-secret: <CRON_SECRET>`), or a verified platform-admin Bearer JWT.
- **Per-job kill switch:** set `JOB_<UPPER_SNAKE_NAME>_DISABLED=true` (for
  example `JOB_BACKUP_ARTIFACT_CHECK_DISABLED=true`).
- **Registered jobs:**
  - `backup-artifact-check` (local-only; never schedule on Vercel Cron)
  - `export-jobs` (async workspace export sweeper)
  - `audit-log-retention` (retention pruning job)
  - `notifications-sweep` (tenant/guest reminder sweep)
  - `dorm-recurring-billing` (daily dormitory cycle charge generation)
  - `owner-digest` (weekly/monthly automated owner digest emails via `MailService`; opt-in per organization, kill switch `JOB_OWNER_DIGEST_DISABLED=true`)
- **Retry semantics:** the run endpoint always returns HTTP 200 — judge by
  `results[].status` and the `public.jobs` audit rows. Re-running with the
  same idempotency key retries a `failed` run and reclaims a `running` row
  abandoned >10 minutes ago (killed invocation); `succeeded` rows de-dupe.
  With no `jobName` (all jobs), a supplied `idempotencyKey` is a prefix:
  each job runs under `{prefix}:{jobName}`.

### Triggering locally

```bash
curl -sS -X POST http://localhost:4000/api/v1/internal/jobs/run \
  -H "Authorization: Bearer $CRON_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"jobName":"backup-artifact-check"}'
```

### Vercel Cron (founder-applied)

How it runs: Vercel Cron is not a worker — on schedule, Vercel sends an HTTP
`GET` to the configured path on your deployment (which the `vercel.json`
rewrite routes into the API's serverless function). If the `CRON_SECRET`
env var is set in the Vercel project, Vercel attaches it automatically as
`Authorization: Bearer <CRON_SECRET>`, which `InternalJobGuard` verifies;
the job then executes inside that single short-lived invocation (subject to
the function's max duration) and records its run in `public.jobs`.

`apps/api/vercel.json` schedules daily `notifications-sweep` and
`dorm-recurring-billing` jobs. Other server-side jobs (`export-jobs`,
`audit-log-retention`) can be added the same way:

```json
"crons": [
  { "path": "/api/v1/internal/jobs/run?jobName=export-jobs", "schedule": "0 19 * * *" },
  { "path": "/api/v1/internal/jobs/run?jobName=audit-log-retention", "schedule": "30 20 * * *" },
  { "path": "/api/v1/internal/jobs/run?jobName=notifications-sweep", "schedule": "0 3 * * *" },
  { "path": "/api/v1/internal/jobs/run?jobName=dorm-recurring-billing", "schedule": "15 3 * * *" }
]
```

(Hobby tier allows daily crons.) Do **not** schedule
`backup-artifact-check` on Vercel — see above; trigger that one locally.
