# Self-Serve Organization Data Export Setup (P1.2)

Organization owners can download a point-in-time `.zip` snapshot (JSON + CSV tables) of their workspace from **Settings → Export my data** (`POST /api/v1/organizations/current/export`).

Exports are stored in a **private** Supabase Storage bucket named `org-exports` at `{organization_id}/{exportId}.zip` and delivered via 1-hour signed URLs. Only organization owners and platform administrators can request or download exports.

If the `org-exports` bucket has not been created yet, export requests degrade honestly: the export record stores `status = 'failed'` with the storage error message, and re-requesting the same day retries the export instead of replaying the failure.

Exports now run **asynchronously** (`POST /api/v1/organizations/current/export` returns HTTP `202` with `status = 'pending'`, kicking background work via Vercel `waitUntil` or `setImmediate`, with an idempotent `POST /api/v1/organizations/current/export/:id/process` safety net and `export-jobs` cron recovery for stalled/pending rows up to 3 attempts). Owners can also permanently delete their workspace via **Settings → Export my data → Delete workspace** (`POST /api/v1/organizations/current/purge`), gated by primary-owner status, backup download acknowledgement, exact workspace-name confirmation, and a fresh TOTP/recovery code (`048_async_exports_and_owner_purge.sql`).

---

## Founder Setup Checklist (Create the Private `org-exports` Bucket)

Choose **one** of these three options:

### Option 1: Supabase Dashboard (fastest)
1. Open **Supabase Dashboard → your project → Storage**.
2. Click **New bucket**.
3. Name: `org-exports`.
4. Leave **Public bucket** **OFF** (private).
5. Click **Create bucket** (no public RLS policies needed — the API uploads and generates signed URLs server-side using `SUPABASE_SECRET_KEY`).

### Option 2: Supabase SQL Editor
Run in **Supabase Dashboard → SQL Editor**:

```sql
INSERT INTO storage.buckets (id, name, public)
VALUES ('org-exports', 'org-exports', false)
ON CONFLICT (id) DO NOTHING;
```

### Option 3: Local Admin Script
With `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set in `apps/api/.env`:

```bash
pnpm --filter api exec node scripts/ensure-export-bucket.mjs
```

---

## Verification
1. Sign in as an organization owner in the app.
2. Open **Settings → Export my data** and click **Export workspace data**.
3. Confirm the job completes (`Ready`) and **Download .zip** downloads `{exportId}.zip` containing `manifest.json`, `json/*.json`, and `csv/*.csv`.
