# ADR 0003: Redis Read-Cache Layer (Fail-Open)

## Status
Accepted

## Date
2026-12-24

## Context
Nexestate's API reads tenant data directly from PostgreSQL through
`DatabaseService.tenantQuery`/`tenantTransaction` under RLS. Several hot read
paths (dashboard aggregates, feature-flag resolution, property lists/summaries)
repeat the same expensive queries per request and per organization. The
deployment already includes a Redis 7 service in `compose.yaml`, but nothing
consumed it.

Echo Gate (`../echo-gate`) established the house pattern for optional Redis
caching: a URL-gated client where every operation fails open, a degradation
signal, explicit TTLs, and no 5xx responses caused by cache outages (ADR 0001
there). This record adapts that pattern to a NestJS + PostgreSQL tenant API.

## Decision
1. **Optional by configuration.** `REDIS_URL` enables the cache. With no URL
   (or `REDIS_ENABLED=false`) no Redis client is created and every read goes
   to PostgreSQL as before. Boot never blocks on Redis: the client connects
   lazily in the background with short connect/command timeouts, offline
   queueing disabled, and capped retry backoff.
2. **Fail-open.** All cache operations are best-effort. Reads skip Redis when
   it is not ready; command errors are logged (rate-limited) and marked
   degraded, and the loader queries PostgreSQL. Cache writes and invalidations
   never fail or delay a request's correctness. On recovery the service bumps
   a global cache epoch so entries that survived an outage during which
   invalidations were lost are no longer read.
3. **Tenant-scoped versioned keys.** Entry keys are
   `{prefix}:v1:e{epoch}:{namespace}:g{globalNamespaceVersion}:o{orgId}:v{orgVersion}:{suffix}`.
   Every key includes the organization id. RLS and controller-level permission
   filtering are unchanged; scope-sensitive results add a hash of the effective
   scope/filters to `{suffix}`.
4. **Eviction on updates plus TTL.**
   - `DatabaseService.tenantTransaction` detects mutating SQL (leading
     `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE`/`MERGE`, including `tenantQuery`)
     and, after `COMMIT`, bumps the organization version. Every cached entry
     for that organization becomes unreachable immediately, without key scans.
   - Global changes (feature-flag definitions) bump a namespace-wide version.
     Per-organization overrides bump the organization version.
   - Every entry is written with a TTL from `CACHE_TTL_SECONDS`. Versioned keys
     make stale-write races harmless (a slow reader writes under the old
     version) and TTL bounds anything missed.
5. **Configured TTL constants** in `apps/api/src/cache/cache.constants.ts`:
   `THIRTY_SECONDS`, `ONE_MINUTE`, `FIVE_MINUTES`, `ONE_HOUR`. Initial
   integrations use 60s for dashboard and property reads and 300s for resolved
   feature flags.
6. **Non-blocking health.** `GET /api/v1/health` remains the database readiness
   probe. `GET /api/v1/health/cache` reports `{ enabled, status, reachable }`
   (`disabled` when no Redis is configured) so a cache outage never flips the
   uptime monitor or fails readiness.
7. **Redis eviction policy.** When Redis enforces `maxmemory`, deployments must
   use `volatile-lru` (not `allkeys-lru`). Version/epoch counters have no TTL
   and must never be evicted while entries with TTLs still exist, otherwise a
   counter could reset and resurface stale entries. `compose.yaml` configures
   this policy.

## Consequences
- Expected hit paths skip their PostgreSQL queries; misses populate Redis
  asynchronously within the response (writes are best-effort).
- Any tenant write invalidates all cached reads for that organization. This is
  deliberately coarse and correct; write-heavy workspaces see more misses
  until a namespace-aware map is justified.
- Cached values are JSON-normalized (`Date` becomes ISO string, `undefined`
  fields drop), matching what the HTTP JSON layer already returns.
- Initial cached namespaces: `dashboard` (`getSummary`, `getOverview`),
  `properties` (list, summary, paginated, by id), `feature-flags`
  (`resolveForOrganization`, `isEnabled`), `businesses` (list, summary,
  paginated, by id), `spaces` (list, by id), `tenants` (list, paginated, by
  id), `members` (directory list), `leases` (list, by id), `buildings` and
  `floors` (list by parent, by id), `inventory` (product list, search,
  barcode lookup, low-stock, by id), `pos` (OTC items, recent orders), and the
  `rent`, `finance`, `lodge`, and `dormitory` summaries. Scope-sensitive reads
  include the normalized filter/scope in the key. Auth tokens, sessions, 2FA
  data, and payment secrets are never cached.
- Tests cover disabled mode, command failures/recovery, tenant isolation,
  invalidation, TTLs, and uncached partial dashboard fallbacks; existing e2e
  suites run without Redis configured to prove the DB-only path is unchanged.

## Verification
```bash
pnpm --filter api run test
pnpm --filter api run lint
pnpm --filter api run build
pnpm run check:pins
```
