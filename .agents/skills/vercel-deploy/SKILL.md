---
name: vercel-deploy
description: Reference SOP for deploying Nexestate's two Vercel projects (apps/api and apps/property-web) with Supabase Free tier pooling and CORS/TLS settings.
---

# Vercel + Supabase Deployment SOP

Nexestate deploys as two Vercel projects (`apps/api` and `apps/property-web`) against one Supabase project. Full details live in `docs/vercel-supabase-deploy.md`.

## 1. Critical Configuration Invariants
- **Two DB URLs**:
  - Runtime `DATABASE_URL`: Supabase **Transaction pooler** (port `6543`) as `nexestate_app.<PROJECT-REF>` with `DATABASE_POOL_MAX=1`.
  - Migrations `MIGRATION_DATABASE_URL`: Supabase **Session pooler** (port `5432`) or Direct URL as `postgres.<PROJECT-REF>`.
- **Vercel Serverless Entrypoint**: `apps/api/vercel.json` routes all paths to `api/index.mjs`, which caches the initialized Express adapter from `dist/app.factory.js`.
- **CORS & Rate Limiting**: `trust proxy` is enabled automatically when `VERCEL=1` or `NODE_ENV=production`. Prefer exact `CORS_ORIGINS` (or `https://<project>-*.vercel.app`) rather than `https://*.vercel.app`.
- **Frontend Config**: `apps/property-web/vercel.json` sets `"framework": "nextjs"`. Remember `NEXT_PUBLIC_*` variables are baked at build time.

## 2. Post-Migration & Smoke Check
```bash
MIGRATION_DATABASE_URL="..." APP_DB_ROLE="nexestate_app" APP_DB_PASSWORD="..." \
  pnpm db:migrate && pnpm db:set-role-password && pnpm db:status
```
Verify `GET https://<api-domain>/api/v1/health` returns `{"status":"ok","details":{"database":{"status":"up"}}}`.
