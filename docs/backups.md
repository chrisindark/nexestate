# Database backups and restore drills

Supabase's Free tier has no point-in-time recovery and no managed backups, so
external dumps are the only recovery path until the project is on a paid plan.
A dump stored on the database host (or only on one laptop) is not a backup:
copy every dump off-site and keep a retention window.

## Free-beta RPO/RTO (confirmed 2026-12-24)

These targets apply while Nexestate is in free beta with no paying customers
and a founder-operated, ₹0 backup setup:

- **RPO: 6 hours.** The local launchd job dumps the database + Auth users every
  6 hours while the backup host (developer Mac) is awake; take an extra manual
  dump before every migration or risky operation. The nightly encrypted GitHub
  artifact is the off-machine second line, so worst-case off-site loss is up to
  ~24 hours if the Mac is offline or lost between nightly runs. This trade-off
  is accepted for the free beta.
- **RTO: best effort within 1 business day end-to-end; measured database
  restore ~3s.** The 2026-12-11 drill measured `migrate` + data-only restore of
  the dump into a disposable `postgres:17-alpine` at ~3s with row counts and
  RLS intact. Full project-loss recovery also needs a replacement Supabase
  project, Auth user recreation from the matching export, env update and API
  redeploy; that end-to-end path has not been timed yet and remains a
  founder-operated best-effort target for the free beta.
- **PITR stays post-beta.** Supabase Free tier has no point-in-time recovery or
  managed backups. Revisit Supabase Pro PITR as a **paid-launch gate** when
  paying customers exist (or formally accept the documented 6h RPO / measured
  restore RTO). Keep dumps as a second line either way.

## Take a backup

```bash
pnpm db:backup
```

The script uses `MIGRATION_DATABASE_URL`, then `DIRECT_URL`, then
`DATABASE_URL` (a direct or session connection; `pg_dump` cannot use the
transaction pooler). It dumps the `public` schema in custom format, compressed,
without ownership or grant statements, and writes:

```text
apps/api/.backups/nexestate-<UTC timestamp>.dump
```

If `pg_dump` fails or produces an empty file, the script deletes the partial
file and exits non-zero. Requires the PostgreSQL client tools (`pg_dump`,
`pg_restore`) on `PATH`.

Only `public` is dumped: the application's tables, functions, policies and
rows. Supabase-managed schemas such as `auth` are not covered by `pg_dump`, so
the same run also exports Auth users via the Supabase Admin API
(`GET /auth/v1/admin/users`, needs `SUPABASE_URL` + `SUPABASE_SECRET_KEY` in
`apps/api/.env`) to `auth-users-<stamp>.json` — ids, emails, and metadata with
password material stripped. That preserves the `id` → `organization_members`
mapping for a full project-loss recovery; passwords themselves are **not**
recoverable (users get password-reset/invite emails on recovery). Set
`BACKUP_AUTH_EXPORT=false` to skip (e.g. a local-only database with no
Supabase Auth). Partial configuration (only one of URL/secret set) fails the
run loudly instead of silently skipping.

Every artifact gets a `<file>.sha256` sidecar, and the dump is verified with
`pg_restore --list` before the run reports success. Verify a set any time
from inside the backup directory (sidecars store bare filenames):

```bash
cd apps/api/.backups && shasum -a 256 -c *.sha256
```

| Variable                | Default             | Meaning                                |
| ----------------------- | ------------------- | -------------------------------------- |
| `BACKUP_DIR`            | `apps/api/.backups` | output directory                       |
| `BACKUP_RETENTION_DAYS` | `30`                | local artifacts older than this are pruned |
| `BACKUP_AUTH_EXPORT`    | (enabled)           | set `false` to skip the Auth users export |

`apps/api/.backups/` and `*.dump` are git-ignored. Never commit a dump or an
Auth export.

## Local-first schedule (zero budget, developer Mac)

No domain or cloud backup service required: `pg_dump` runs on this Mac and
pulls from Supabase over the network. Install a per-user launchd job
(every 6 hours, runs `db-backup.mjs` directly; coalesces missed intervals
after sleep/wake):

```bash
apps/api/scripts/install-local-backup.sh            # install/reload
apps/api/scripts/install-local-backup.sh --run-now  # install + run once now
apps/api/scripts/install-local-backup.sh --uninstall
tail -f apps/api/.backups/backup-launchd.log        # job output
```

Re-run the installer after upgrading Node (nvm paths change; the plist pins
the absolute node binary). This gives snapshot recovery points every ~6h
while the Mac is awake — **not** continuous PITR, which Free tier cannot do.

## Store it off-site

Upload immediately after the dump. Any object store works; the dump contains
every tenant's data, so encrypt at rest and keep the bucket private.

```bash
aws s3 cp apps/api/.backups/<file>.dump s3://<bucket>/nexestate/<file>.dump
# or: rclone copy <file> remote:<bucket>/nexestate/
```

Keep at least 30 days off-site even though the local retention is shorter.

## Schedule it

`.github/workflows/backup.yml` runs nightly (03:00 Asia/Kolkata) and on manual
dispatch: installs the PG17 client, runs `pnpm db:backup` (dump + Auth
export, each with a `.sha256` sidecar), encrypts with AES-256/PBKDF2 when
the `BACKUP_ENCRYPTION_PASSPHRASE` secret is set (plaintext is deleted on
the runner and a workflow warning fires if it is not), and uploads artifacts
with 30-day retention. Decrypt a downloaded artifact set with:

```bash
for f in *.enc; do
  openssl enc -d -aes-256-cbc -pbkdf2 -in "$f" -out "${f%.enc}" -pass env:BACKUP_ENCRYPTION_PASSPHRASE
done
```

Required GitHub configuration (Settings → Secrets and variables → Actions),
configured 2026-12-12 and verified green through 2026-12-24:

| Kind   | Name                          | Value |
| ------ | ----------------------------- | ----- |
| Secret | `BACKUP_DATABASE_URL`         | Supabase **direct/session** URL (never the transaction pooler) |
| Secret | `SUPABASE_SECRET_KEY`         | `sb_secret_...` or legacy service_role key |
| Secret | `BACKUP_ENCRYPTION_PASSPHRASE` | long random passphrase, stored in a password manager too |
| Variable | `SUPABASE_URL`              | `https://<project-ref>.supabase.co` |

The workflow fails (`if-no-files-found: error`) rather than passing with no
artifact. GitHub schedules can be delayed; the local launchd job remains the
primary copy and this is the off-machine second line.

**Local cadence check (2026-12-24):** launchd artifacts landed at 02:34, 08:35
and 14:36 UTC (6-hour cadence), each verified with `pg_restore --list`; the
latest dump was ~1.3 MiB with a matching 14-user Auth export.

**Workflow green check (2026-12-24):** all 12 nightly scheduled runs since
2026-12-13 succeeded (plus the 2026-12-12 manual dispatch; latest run
`51484415709`, 1m23s, `master`). The latest artifact `nexestate-backup-51484415709` contains only `.enc` files plus
`.sha256` sidecars (plaintext removed); downloaded locally, decrypted with the
stored passphrase, both checksums verified `OK`, and `pg_restore --list` read
the dump successfully. The workflow log confirms
`Artifacts encrypted with AES-256 (PBKDF2). Plaintext removed.` and no
unencrypted-artifact warning was emitted.

Also run `pnpm db:backup` before `pnpm db:migrate` in any release process:

```bash
pnpm db:backup && pnpm db:migrate && pnpm db:status
```

## Restore drill (run quarterly, and after changing the schema)

Prove the dump restores; do not wait for an incident to find out it does not.

1. Create a **scratch** database: a second Supabase project or a local
   PostgreSQL instance. Never point the drill at production. **Match the
   production major version** (Supabase project is PG17): `pg_dump` 18 emits
   `SET transaction_timeout`, which a PG16 scratch rejects. Use
   `postgres:17-alpine` for local drills, and `DATABASE_SSL=false` for local
   targets (the app `.env` defaults SSL on and local servers refuse it).
2. Restore:

   ```bash
   RESTORE_DATABASE_URL="postgresql://postgres:<pw>@<scratch-host>:5432/postgres?sslmode=require" \
   RESTORE_CONFIRM=restore \
   pnpm db:restore apps/api/.backups/<file>.dump
   ```

   The script drops and recreates the `public` schema, then restores in a
   single transaction. It refuses a target that matches `DATABASE_URL`,
   `MIGRATION_DATABASE_URL`, or `DIRECT_URL` unless
   `RESTORE_ALLOW_SAME_TARGET=1` is set. Do not set that flag against
   production.

3. Verify the data:

   ```bash
   psql "$RESTORE_DATABASE_URL" -c 'select count(*) from organizations;'
   psql "$RESTORE_DATABASE_URL" -c 'select count(*) from public.tenants;'
   psql "$RESTORE_DATABASE_URL" -c 'select count(*) from public.leases;'
   psql "$RESTORE_DATABASE_URL" -c 'select count(*) from public.rent_charges;'
   ```

   Compare against the source project. Spot-check the newest rows in a table
   written since the dump.

4. Verify RLS survived:

   ```sql
   select relname
   from pg_class
   where relnamespace = 'public'::regnamespace
     and relkind = 'r'
     and not relrowsecurity;
   ```

   Every tenant table should be absent from that list.

5. Record the date, dump file, restore duration, and any missing objects.
6. Destroy the scratch project.

**Drill log**

- **2026-12-11** (local-first setup): dump `nexestate-20261211T175715Z.dump`
  (973.7 KiB) + `auth-users-…175715Z.json` (6 users), produced by the launchd
  job itself (exit 0). Restored via the production disaster path
  (`db:migrate` → `db:restore --data-only`) into disposable
  `postgres:17-alpine`: migrate+restore took ~3s, row counts matched source
  exactly (89 organizations, 9 tenants, 22 leases, 225 rent charges, 75 POS
  orders), and RLS was intact (only `schema_migrations` lacks RLS, as
  expected). Scratch container destroyed after verification.

Inspect a dump without restoring with `pg_restore --list <file>.dump`.

## If the database is lost

The dump omits ownership and grants, so rebuild the schema from migrations and
then load the rows.

1. Provision a replacement Supabase project and set `MIGRATION_DATABASE_URL`,
   `DIRECT_URL`, `DATABASE_URL`, and `APP_DB_PASSWORD` for it.
2. Run `pnpm db:migrate` (creates the role, schema, policies and grants) and
   `pnpm db:status`.
3. Load the latest dump as data only:

   ```bash
   RESTORE_DATABASE_URL="<new-project direct URL>" \
   RESTORE_CONFIRM=restore \
   pnpm db:restore --data-only apps/api/.backups/<file>.dump
   ```

   This keeps the migrated schema, inserts tables in foreign-key order, and
   skips `public.schema_migrations` so the bookkeeping from step 2 stays. Each
   table loads in its own transaction, so a failure part-way leaves partial
   rows: restore into a fresh project, or truncate the `public` tables before
   retrying.

4. Rotate `APP_DB_PASSWORD` with `pnpm db:set-role-password`.
5. Confirm `/api/v1/health` reports the database as up, then redeploy the API
   with the new connection strings.
6. Recreate Supabase Auth users from the matching `auth-users-<stamp>.json`
   export (same run as the dump), **preserving their `id`s** via the Admin API
   (`auth.admin.createUser({ id, email, app_metadata, user_metadata })`) so
   `organization_members.user_id` still matches. Passwords are not in the
   export — recovered users must set new passwords via reset/invite emails.
   If only the database was lost (project intact), Auth users already exist
   and this step is a no-op.
