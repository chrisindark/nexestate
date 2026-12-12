# Observability: Sentry + uptime monitoring

Zero-budget setup (decisions 2026-12-12): Sentry SaaS free tier for errors,
email-only alerts, web-only source maps for now, UptimeRobot free for uptime.

## Sentry projects

Two projects in the same Sentry org (DSNs already configured in `apps/api/.env`
and `apps/property-web/.env`):

| Project | DSN env | Captures |
| --- | --- | --- |
| API (`nexestate-api`) | `SENTRY_DSN` in `apps/api` | NestJS API 5xx + handled service failures |
| Web (`nexestate-web`) | `NEXT_PUBLIC_SENTRY_DSN` (+ server `SENTRY_DSN`) in `apps/property-web` | Browser, Server Components, edge, `proxy.ts`, error boundaries |

PII collection is disabled in every SDK init (no user info, cookies, headers,
bodies, query params, or DB query data; `scrubSentryEvent` redacts further).
Session Replay stays off. Environments: `production` in Vercel,
`development` from local machines/docker (set `SENTRY_ENVIRONMENT` explicitly
in Vercel Production envs for both projects).

Quota watch: free tier is ~5k errors/mo. `SENTRY_TRACES_SAMPLE_RATE=0.1` also
consumes performance quota — review usage in Sentry after a week of real
traffic and lower/disable traces in the Vercel envs if it dominates (founder
decision, env-only change).

Smoke test (2026-12-12): a manually captured exception from the local docker
stack (`P0.1 observability smoke test`, event `bf9b30ead38649edb5f203a155f3bd6e`)
landed in the API project tagged `development` — flow verified end-to-end.

## Alert rules (dashboard — founder action, email only)

**Deferred by founder decision (2026-12-12):** no auth token and no alert
rules for now — founder monitors new signups (admin dashboard) and the Sentry
issue dashboard manually. Re-enable this section (token + rules below) before
external users onboard. Source-map upload stays inert until the token exists.

Create in **each** project (Settings → Alerts → Issues → Create Alert):

1. **New issue (instant email)**
   - Condition: *An issue is first seen*
   - Action: *Send an email notification* → your email
2. **Regression (instant email)**
   - Condition: *A resolved issue regresses*
   - Action: *Send an email notification* → your email
3. Optional later: spike rule (*issue frequency* > 10 events / 10 min) once
   traffic exists; skip until then to keep the free-tier inbox quiet.

No Slack/Discord by decision (2026-12-12): email only, instant per new issue.

## Source maps (web only for now)

`apps/property-web/next.config.ts` wraps the config in
`withSentryConfig` from `@sentry/nextjs/config` (the `./config` subpath is
required in v11 — the main entry does not export it at runtime).
Upload runs at build time and is **skipped gracefully** when the three env
vars are absent, so local/CI builds without them still pass (verified
2026-12-12).

Enable per deployment:

1. Sentry → Settings → Account → Auth Tokens → Create token with scopes:
   `project:releases`, `project:write` (org read is included by default
   templates). Copy once; it is not shown again.
2. Vercel project `property-web` → Settings → Environment Variables
   (Production + Preview, Sensitive):
   - `SENTRY_ORG` = org slug (from the DSN/settings URL)
   - `SENTRY_PROJECT` = web project slug
   - `SENTRY_AUTH_TOKEN` = token above
3. Redeploy; the build log should show source maps uploaded to a release
   named after the commit. Stack traces in Sentry then resolve to
   TypeScript sources.

API source maps are deferred (Nest output is unminified and readable;
revisit when `apps/pos-web` ships and do both server apps together).

## Uptime monitoring (UptimeRobot, free)

Two monitors configured by founder (2026-12-12), 5-minute interval,
email alert contact:

| Monitor | URL | Expect |
| --- | --- | --- |
| Web app | production web origin `/` | HTTP 200 |
| API health | production API origin `/api/v1/health` | HTTP 200, `database: up` |

Notes: when `apps/pos-web` ships, add a third monitor for it (separate
project, separate page). Alert routing stays email-only by decision.
