# Document Vault Setup (P2.4)

Nexestate's **Document Vault** centralizes sensitive workspace files—tenant Aadhaar/PAN KYC documents, signed rental agreements, lodge guest IDs (Form-C), expense/vendor bill receipts, and support ticket screenshots—under strict organization isolation and **P0.3** `storageMb` plan quotas.

Every file is uploaded directly to a **private** Supabase Storage bucket named `org-vault` at `{organization_id}/{document_id}/{filename}` and accessed via 1-hour signed download URLs.

If the `org-vault` bucket has not been provisioned yet (or `SUPABASE_URL`/`SUPABASE_SECRET_KEY` are absent in local development), upload requests degrade honestly with an explicit configuration error rather than creating unbacked records.

---

## Founder Setup Checklist (Create the Private `org-vault` Bucket)

Choose **one** of these three options:

### Option 1: Supabase Dashboard (fastest)
1. Open **Supabase Dashboard → your project → Storage**.
2. Click **New bucket**.
3. Name: `org-vault`.
4. Leave **Public bucket** **OFF** (private).
5. Optionally set max file size to **15 MB** (`15728640` bytes).
6. Click **Create bucket** (no public Storage RLS policies are needed — `apps/api` signs scoped upload and download URLs server-side using `SUPABASE_SECRET_KEY`).

### Option 2: Supabase SQL Editor
Run in **Supabase Dashboard → SQL Editor**:

```sql
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('org-vault', 'org-vault', false, 15728640)
ON CONFLICT (id) DO NOTHING;
```

### Option 3: Local Admin Script
With `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set in `apps/api/.env`:

```bash
pnpm --filter api exec node scripts/ensure-vault-bucket.mjs
```

---

## Verification
1. Open **Settings → Plan & usage** (`storageMb`) and confirm document storage usage shows live tracked MB against your plan cap.
2. Open **Rent / Tenants**, **Lodge**, **Expenses**, or **Help & Support → Submit a ticket**, attach a PDF/image, and confirm it previews/downloads via signed URL and increments tracked usage.
