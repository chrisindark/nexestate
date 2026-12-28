# Docker Local Stack

Nexestate runs locally with Postgres 17.12 Alpine, Redis 7 Alpine, and the
NestJS API + both Next.js apps (`property-web` and `pos-web`) in containers.
`compose.yaml` uses `expose:` (no host `ports:`) so services do not collide
with host processes or the other local coalition stacks; on OrbStack they are
reachable through their project hostnames.

## Services

| Service | Image / Dockerfile | Exposed | Local URL |
| --- | --- | --- | --- |
| `postgres` | `postgres:17.12-alpine` | `5432` | `postgres.nexestate.orb.local:5432` |
| `redis` | `redis:7-alpine` | `6379` | `redis.nexestate.orb.local:6379` |
| `migrate` (one-shot) | `apps/api/Dockerfile.dev` | — | runs `node scripts/migrate.mjs` before API starts |
| `api` | `apps/api/Dockerfile.dev` | `4000` | `http://api.nexestate.orb.local:4000/api/v1` · Swagger `http://api.nexestate.orb.local:4000/api/docs` |
| `web` | `apps/property-web/Dockerfile.dev` | `3000` | `http://web.nexestate.orb.local:3000` |
| `pos-web` | `apps/pos-web/Dockerfile.dev` | `3001` | `http://pos-web.nexestate.orb.local:3001` |

Production images (non-root, standalone Next output, healthcheck) live in
`apps/api/Dockerfile`, `apps/property-web/Dockerfile`, and
`apps/pos-web/Dockerfile`. `.github/workflows/docker.yml` builds/scans all
three images (GHCR) and is the same build path used for container hosts.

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
docker compose --profile full logs -f api web pos-web
```

If you already keep root secrets in `.env.local`, either pass it explicitly:

```bash
docker compose --env-file .env.local --profile full up -d --build
```

…or symlink `.env -> .env.local` (git-ignored) as done in the other local
stacks. `compose.yaml` also reads `apps/api/.env`, `apps/property-web/.env`,
and the optional `apps/pos-web/.env` through `env_file`, with explicit
Compose `environment` overrides pointing the API at `postgres` and `redis` on
the Compose network.

## Verify the build and prerequisites

```bash
# API health (database up)
curl -sf http://api.nexestate.orb.local:4000/api/v1/health | jq

# Both Next apps and their /api rewrite to the API container
curl -s -o /dev/null -w 'web %{http_code}\n' http://web.nexestate.orb.local:3000/
curl -s -o /dev/null -w 'pos %{http_code}\n' http://pos-web.nexestate.orb.local:3001/
curl -s -o /dev/null -w 'web proxy %{http_code}\n' http://web.nexestate.orb.local:3000/api/v1/health
curl -s -o /dev/null -w 'pos proxy %{http_code}\n' http://pos-web.nexestate.orb.local:3001/api/v1/health

# Swagger UI + exported spec
curl -s -o /dev/null -w 'swagger %{http_code}\n' http://api.nexestate.orb.local:4000/api/docs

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
docker compose --profile full stop api web pos-web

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
  --build-arg NEXT_PUBLIC_API_URL=http://api.nexestate.orb.local:4000 \
  --build-arg NEXT_PUBLIC_APP_URL=http://web.nexestate.orb.local:3000 \
  --build-arg NEXT_PUBLIC_POS_URL=http://pos-web.nexestate.orb.local:3001 \
  --build-arg NEXT_PUBLIC_API_PROXY=true .
docker build -f apps/pos-web/Dockerfile -t nexestate-pos-web:local \
  --build-arg NEXT_PUBLIC_API_URL=http://api.nexestate.orb.local:4000 \
  --build-arg NEXT_PUBLIC_APP_URL=http://pos-web.nexestate.orb.local:3001 \
  --build-arg NEXT_PUBLIC_SITE_URL=http://pos-web.nexestate.orb.local:3001 \
  --build-arg NEXT_PUBLIC_PROPERTY_URL=http://web.nexestate.orb.local:3000 \
  --build-arg NEXT_PUBLIC_API_PROXY=true .
```

`NEXT_PUBLIC_*` values are inlined at build time for production images, so
pass live Supabase/Sentry/API values when building or deploying to Vercel /
Render / Railway. Vercel setup is documented in
[`vercel-supabase-deploy.md`](./vercel-supabase-deploy.md).
