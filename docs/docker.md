# Docker Local Stack

Nexestate runs locally with Postgres 17.12 Alpine, Redis 7 Alpine, and the
NestJS API + all three Next.js apps (`property-web`, `pos-web`, and `pms-web`)
in containers. `compose.yaml` publishes every service port on the host loopback
interface (`127.0.0.1`) using host-port mapping (`localhost:5432`, `localhost:6379`,
`localhost:4000`, `localhost:3000`, `localhost:3001`, `localhost:3002`). Change
the host ports with `POSTGRES_PORT`, `REDIS_PORT`, `API_PORT`, `WEB_PORT`,
`POS_WEB_PORT`, and `PMS_WEB_PORT` if sibling local stacks need different ports.
Containers still reach each other over the Compose network by service name
(`postgres:5432`, `redis:6379`, `api:4000`); the Next.js `/api` rewrite targets
the internal `WEB_API_PROXY_URL=http://api:4000`.

## Redis read cache

Compose sets `REDIS_URL=redis://redis:6379/0` on the API container and runs
Redis 7 with `--maxmemory 256mb --maxmemory-policy volatile-lru` so the
non-TTL cache version counters stay resident under memory pressure. Caching is
optional and fail-open: leave `REDIS_URL` unset (or set `REDIS_ENABLED=false`)
and every read goes to PostgreSQL as before; if Redis is configured but
missing or unreachable, cache operations log a degraded-cache warning and the
API still serves requests from PostgreSQL. `GET /api/v1/health/cache` reports
`{ enabled, status, reachable }`; `GET /api/v1/health` remains the
database-only readiness probe. Host-run API processes should use
`REDIS_URL=redis://localhost:6379/0` instead of the Compose service name.

## Services

| Service | Image / Dockerfile | Host port (loopback) | Local URL |
| --- | --- | --- | --- |
| `postgres` | `postgres:17.12-alpine` | `POSTGRES_PORT` (`5432`) | `localhost:5432` |
| `redis` | `redis:7-alpine` | `REDIS_PORT` (`6379`) | `localhost:6379` |
| `migrate` (one-shot) | `apps/api/Dockerfile.dev` | — | runs `node scripts/migrate.mjs` before API starts |
| `api` | `apps/api/Dockerfile.dev` | `API_PORT` (`4000`) | `http://localhost:4000/api/v1` · Swagger `http://localhost:4000/api/docs` |
| `web` | `apps/property-web/Dockerfile.dev` | `WEB_PORT` (`3000`) | `http://localhost:3000` |
| `pos-web` | `apps/pos-web/Dockerfile.dev` | `POS_WEB_PORT` (`3001`) | `http://localhost:3001` |
| `pms-web` | `apps/pms-web/Dockerfile.dev` | `PMS_WEB_PORT` (`3002`) | `http://localhost:3002` |

All app services restart `unless-stopped` and declare healthchecks so
`docker compose --profile full ps` reports `healthy` once Next.js and the API
finish compiling. Dev images install dependencies from the frozen lockfile at
build time and disable pnpm's per-run workspace verification, so container
starts do not trigger a full-workspace reinstall.

Production images (non-root, standalone Next output, healthcheck) live in
`apps/api/Dockerfile`, `apps/property-web/Dockerfile`,
`apps/pos-web/Dockerfile`, and `apps/pms-web/Dockerfile`.
`.github/workflows/docker.yml` builds/scans all four images (GHCR) and is the
same build path used for container hosts.

## Bring up from a clean checkout

```bash
cp .env.docker.example .env
# fill SUPABASE_URL / SUPABASE_SECRET_KEY / NEXT_PUBLIC_SUPABASE_* and any optional mail/Sentry values
cp apps/api/.env.example apps/api/.env
cp apps/property-web/.env.example apps/property-web/.env

docker compose --profile full up -d --build
docker compose --profile full ps
```

Useful logs:

```bash
docker compose --profile full logs -f api web pos-web pms-web
```

If you already keep root secrets in `.env.local`, either pass it explicitly:

```bash
docker compose --env-file .env.local --profile full up -d --build
```

…or symlink `.env -> .env.local` (git-ignored) as done in the other local
stacks. `compose.yaml` also reads `apps/api/.env`, `apps/property-web/.env`,
`apps/pos-web/.env`, and `apps/pms-web/.env` through `env_file`, with explicit
Compose `environment` overrides pointing the API at `postgres` and `redis` on
the Compose network.

## Verify the build and prerequisites

```bash
# API health (database up)
curl -sf http://localhost:4000/api/v1/health | jq

# All three Next apps and their /api rewrite to the API container
curl -s -o /dev/null -w 'web %{http_code}\n' http://localhost:3000/
curl -s -o /dev/null -w 'pos %{http_code}\n' http://localhost:3001/
curl -s -o /dev/null -w 'pms %{http_code}\n' http://localhost:3002/
curl -s -o /dev/null -w 'web proxy %{http_code}\n' http://localhost:3000/api/v1/health
curl -s -o /dev/null -w 'pos proxy %{http_code}\n' http://localhost:3001/api/v1/health
curl -s -o /dev/null -w 'pms proxy %{http_code}\n' http://localhost:3002/api/v1/health

# Swagger UI + exported spec
curl -s -o /dev/null -w 'swagger %{http_code}\n' http://localhost:4000/api/docs

# Postgres / Redis / containers
docker compose --profile full exec postgres psql -U postgres -d nexestate -c 'select version();'
docker compose --profile full exec redis redis-cli ping
docker compose --profile full ps
```

First request to a Next dev container compiles the route and can take ~15–30s;
later requests are fast. The API `nest start --watch` compiles on startup too
(~20–30s), which is why its healthcheck has a start period.

## Hybrid mode (infra only)

```bash
docker compose up -d          # postgres + redis only
pnpm db:migrate               # run migrations from the host
pnpm dev                      # API + property-web on the host
```

## Rebuild / reset

```bash
# rebuild after Dockerfile/package changes
docker compose --profile full up -d --build

# stop the app containers (keeps data volumes)
docker compose --profile full stop api web pos-web pms-web

# reset local database/redis data (destructive)
docker compose --profile full down -v
```

If you changed `POSTGRES_PASSWORD` or `APP_DB_PASSWORD` after the Postgres
volume was initialized, either recreate the volume (`down -v`) or rotate the
app role password (`pnpm db:set-role-password`); an initialized Postgres volume
keeps the original `POSTGRES_PASSWORD`.

## Production-image build checks

```bash
docker build -f apps/api/Dockerfile -t nexestate-api:local .
docker build -f apps/property-web/Dockerfile -t nexestate-web:local \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000 \
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:3000 \
  --build-arg NEXT_PUBLIC_POS_URL=http://localhost:3001 \
  --build-arg NEXT_PUBLIC_PMS_URL=http://localhost:3002 \
  --build-arg NEXT_PUBLIC_API_PROXY=true .
docker build -f apps/pos-web/Dockerfile -t nexestate-pos-web:local \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000 \
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:3001 \
  --build-arg NEXT_PUBLIC_SITE_URL=http://localhost:3001 \
  --build-arg NEXT_PUBLIC_PROPERTY_URL=http://localhost:3000 \
  --build-arg NEXT_PUBLIC_PMS_URL=http://localhost:3002 \
  --build-arg NEXT_PUBLIC_API_PROXY=true .
docker build -f apps/pms-web/Dockerfile -t nexestate-pms-web:local \
  --build-arg NEXT_PUBLIC_API_URL=http://localhost:4000 \
  --build-arg NEXT_PUBLIC_APP_URL=http://localhost:3002 \
  --build-arg NEXT_PUBLIC_SITE_URL=http://localhost:3002 \
  --build-arg NEXT_PUBLIC_PROPERTY_URL=http://localhost:3000 \
  --build-arg NEXT_PUBLIC_POS_URL=http://localhost:3001 \
  --build-arg NEXT_PUBLIC_PMS_URL=http://localhost:3002 \
  --build-arg NEXT_PUBLIC_API_PROXY=true .
```

`/lodge` and `/dormitory` are served only by the standalone `pms-web` app;
`property-web` redirects those paths to `NEXT_PUBLIC_PMS_URL` (default
`http://localhost:3002`), so set that build arg for any non-local host. The
standalone `apps/pms-web` app runs Lodge, Dormitory, and Hotel workspaces with
zero property/building/floor/space setup.

`NEXT_PUBLIC_*` values are inlined at build time for production images, so
pass live Supabase/Sentry/API values when building or deploying to Vercel /
Render / Railway. Vercel setup is documented in
[`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md); Render Free and
Railway Free API hosting (with GitHub Actions cron) is documented in
[`render-railway-deploy.md`](./render-railway-deploy.md).
