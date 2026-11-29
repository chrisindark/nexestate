# Deploying Nexestate to Vercel + Supabase

This guide covers deploying **Nexestate** (`apps/api` + `apps/web`) as **two separate Vercel projects** backed by **Supabase** (PostgreSQL + Auth).

---

## 1. Supabase Setup & Migrations

1. Create a Supabase project (choose **South Asia / Mumbai `ap-south-1`** for lowest latency in India).
2. From **Connect** (top bar in Supabase Dashboard):
   - Copy the **Direct connection** (or **Session pooler**, port `5432`) URI for running migrations (`MIGRATION_DATABASE_URL`).
   - Copy the **Transaction pooler** (or **Session pooler**) URI for the runtime API (`DATABASE_URL`).
3. From **Project Settings → API Keys**:
   - Copy **Project URL** (`https://<REF>.supabase.co`).
   - Copy **Publishable key** (or legacy `anon` public key).
4. Apply all SQL migrations (`001` through `010`) from your local repository root:

```bash
MIGRATION_DATABASE_URL="postgresql://postgres:<PASSWORD>@db.<REF>.supabase.co:5432/postgres?sslmode=require" pnpm db:migrate
pnpm db:status
```

> **Tip:** If your local machine is IPv4-only and `db.<REF>.supabase.co:5432` times out, use Supabase's **Session pooler** URI (`aws-0-<region>.pooler.supabase.com:5432`, user `postgres.<REF>`) for `MIGRATION_DATABASE_URL` as well.

---

## 2. Deploy Backend (`apps/api`) to Vercel

1. In Vercel, click **Add New → Project** and import your `nexestate` Git repository.
2. Configure **Project Settings**:
   - **Project Name:** `nexestate-api` (or similar)
   - **Root Directory:** click **Edit** and select `apps/api`
   - **Framework Preset:** change from `Vitest` / `Vite` to **`Other`** (Vercel auto-detects `vitest` from `devDependencies`; `apps/api/vercel.json` also sets `"framework": null`)
   - **Build and Output Settings:** leave as **Override off** (reads `apps/api/vercel.json`: `buildCommand: "pnpm run build"`, `outputDirectory: "public"`, `api/index.mjs` serverless handler)
   - Under **Settings → Build and Deployment**, ensure **"Include source files outside of the Root Directory in the Build Step"** is **ON** (needed for pnpm monorepo root `pnpm-lock.yaml`).
3. Add **Environment Variables** before clicking **Deploy**:
   - `NODE_ENV` = `production`
   - `PROJECT_NAME` = `nexestate`
   - `DATABASE_URL` = `<your-supabase-pooler-uri-with-sslmode=require>`
   - `DATABASE_SSL` = `true`
   - `SUPABASE_URL` = `https://<REF>.supabase.co`
   - `SUPABASE_AUTH_ENABLED` = `true`
   - `SUPABASE_JWT_AUDIENCE` = `authenticated`
   - `CORS_ORIGINS` = `http://localhost:3000` (we will add your Vercel web URL right after Step 3)
4. Click **Deploy**, wait for it to finish, and verify:
   - Open `https://<your-api-domain>.vercel.app/api/v1/health` → should return `{"status":"ok","service":"nexestate-api",...}`.

---

## 3. Deploy Frontend (`apps/web`) to Vercel

1. In Vercel, click **Add New → Project** again and import the **same** `nexestate` Git repository.
2. Configure **Project Settings**:
   - **Project Name:** `nexestate-web` (or similar)
   - **Root Directory:** click **Edit** and select `apps/web`
   - **Framework Preset:** **`Next.js`** (auto-detected)
   - Leave Build/Output/Install commands at Vercel defaults.
   - Ensure **"Include source files outside of the Root Directory in the Build Step"** is **ON**.
3. Add **Environment Variables**:
   - `NEXT_PUBLIC_API_URL` = `https://<your-api-domain>.vercel.app` *(no trailing slash)*
   - `NEXT_PUBLIC_APP_URL` = `https://<your-web-domain>.vercel.app` *(you can set/update this after the first deploy if you don't know the exact `.vercel.app` domain yet)*
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<REF>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `<your-supabase-publishable-or-anon-key>`
4. Click **Deploy**.

---

## 4. Connect Backend CORS & Supabase Auth Redirects

Once `nexestate-web` has its production URL (e.g. `https://nexestate-web.vercel.app`):

1. **Update `nexestate-api` CORS on Vercel:**
   - Go to `nexestate-api` → **Settings → Environment Variables**.
   - Update `CORS_ORIGINS` to:
     `https://nexestate-web.vercel.app,https://*.vercel.app`
   - Go to **Deployments** → **Redeploy** the latest `nexestate-api` deployment so the new `CORS_ORIGINS` takes effect.
2. **Update `nexestate-web` `NEXT_PUBLIC_APP_URL` (if needed):**
   - Set `NEXT_PUBLIC_APP_URL=https://nexestate-web.vercel.app` and redeploy `nexestate-web` (`NEXT_PUBLIC_*` variables are baked in at build time).
3. **Update Supabase Auth URL Configuration:**
   - In Supabase Dashboard → **Authentication → URL Configuration**:
     - **Site URL:** `https://nexestate-web.vercel.app`
     - **Redirect URLs:** add `https://nexestate-web.vercel.app/auth/callback` and `https://*.vercel.app/auth/callback`.
4. Open `https://nexestate-web.vercel.app`, sign up / sign in, and verify your dashboard loads live data from Supabase!
