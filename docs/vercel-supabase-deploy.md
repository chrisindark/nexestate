# Deploying Nexestate to Vercel + Supabase

This guide covers deploying **Nexestate** (`apps/web` + `apps/api`) to **Vercel** backed by **Supabase** (PostgreSQL + Auth) so you can access it remotely from anywhere.

---

## 1. Supabase Setup

1. Create a Supabase project (choose **South Asia / Mumbai `ap-south-1`** for lowest latency in India).
2. In **Authentication → URL Configuration**:
   - Set **Site URL** to your Vercel web URL, e.g. `https://nexestate-web.vercel.app`.
   - Add **Redirect URLs**:
     - `https://nexestate-web.vercel.app/auth/callback`
     - `https://*.vercel.app/auth/callback` (if using Vercel preview deployments)
3. From **Project Settings → API** (or **Connect**):
   - Copy **Project URL** (`https://<ref>.supabase.co`)
   - Copy **Publishable / Anon Key**
4. From **Connect → Connection Strings**:
   - **Direct / Session URL** (port `5432`, or session pooler): use for `MIGRATION_DATABASE_URL` so `pg_advisory_lock` works during migrations.
   - **Transaction / Session Pooler URL**: use for `DATABASE_URL` in the Vercel API project.

### Apply SQL Migrations to Supabase

From your local repo root (replace with your Supabase direct/session URL):

```bash
MIGRATION_DATABASE_URL="postgresql://postgres:<PASSWORD>@db.<REF>.supabase.co:5432/postgres?sslmode=require" pnpm db:migrate
```

> **Note on `nexestate_app` password:** Migration `002_create_app_role_and_grants.sql` creates the least-privilege `nexestate_app` role with a local dev placeholder password. If connecting directly as `nexestate_app` on a remote host, immediately rotate its password in Supabase SQL Editor (`ALTER ROLE nexestate_app WITH PASSWORD '<strong-secret>';`). If using Supabase's **Supavisor Pooler** (`postgres.<REF>`), `DatabaseService` connects with SSL automatically and enforces `organization_id` isolation on every query and transaction.

---

## 2. Deploy `apps/api` (NestJS Serverless) to Vercel

1. Create a new Vercel project importing the `nexestate` repository.
2. Set **Root Directory** to `apps/api`.
   - Ensure **"Include source files outside of the Root Directory in the Build Step"** is enabled (Vercel default for pnpm workspaces).
   - `apps/api/vercel.json` configures `"buildCommand": "pnpm run build"` and routes all requests to `apps/api/api/index.mjs`.
3. Configure **Environment Variables** in Vercel (`apps/api` project):
   - `NODE_ENV=production`
   - `PROJECT_NAME=nexestate`
   - `DATABASE_URL=<your-supabase-pooler-or-direct-url-with-sslmode=require>`
   - `DATABASE_SSL=true`
   - `SUPABASE_URL=https://<REF>.supabase.co`
   - `SUPABASE_AUTH_ENABLED=true`
   - `SUPABASE_JWT_AUDIENCE=authenticated`
   - `CORS_ORIGINS=https://<your-web-domain>.vercel.app` (comma-separated; optionally include `https://*.vercel.app` for preview deployments)
4. Deploy and verify `GET https://<your-api-domain>.vercel.app/api/v1/health` returns `{"status":"ok","service":"nexestate-api",...}`.

---

## 3. Deploy `apps/web` (Next.js) to Vercel

1. Create a second Vercel project importing the `nexestate` repository.
2. Set **Root Directory** to `apps/web`.
3. Configure **Environment Variables** in Vercel (`apps/web` project):
   - `NEXT_PUBLIC_API_URL=https://<your-api-domain>.vercel.app`
   - `NEXT_PUBLIC_APP_URL=https://<your-web-domain>.vercel.app`
   - `NEXT_PUBLIC_SUPABASE_URL=https://<REF>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your-supabase-publishable-or-anon-key>`
4. Deploy and sign up / sign in on your Vercel URL!
