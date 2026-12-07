# Database backups and restore drills

Supabase's Free tier has no point-in-time recovery and no managed backups, so
external dumps are the only recovery path until the project is on a paid plan.
A dump stored on the database host (or only on one laptop) is not a backup:
copy every dump off-site and keep a retention window.

Targets to agree on before real customer data:

- **RPO (acceptable data loss):** nightly dumps mean up to 24 hours. Take an
  extra dump before every migration or risky operation.
- **RTO (time to recover):** how long a restore into a scratch project plus DNS
  cut-over takes. Measure it in the drill, do not guess.
- Upgrade to a plan with PITR before launch; keep dumps as a second line.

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
rows. Supabase-managed schemas such as `auth` are excluded, so Auth users are
**not** covered; recover them with Supabase's tooling or a paid plan with PITR.

| Variable                | Default             | Meaning                                |
| ----------------------- | ------------------- | -------------------------------------- |
| `BACKUP_DIR`            | `apps/api/.backups` | output directory                       |
| `BACKUP_RETENTION_DAYS` | `14`                | local dumps older than this are pruned |

`apps/api/.backups/` and `*.dump` are git-ignored. Never commit a dump.

## Store it off-site

Upload immediately after the dump. Any object store works; the dump contains
every tenant's data, so encrypt at rest and keep the bucket private.

```bash
aws s3 cp apps/api/.backups/<file>.dump s3://<bucket>/nexestate/<file>.dump
# or: rclone copy <file> remote:<bucket>/nexestate/
```

Keep at least 30 days off-site even though the local retention is shorter.

## Schedule it

A nightly GitHub Actions job gives an off-site copy with no extra
infrastructure. Add the connection string as the repository secret
`BACKUP_DATABASE_URL` (direct/session URL, not the runtime pooler) and commit a
workflow like:

```yaml
name: Database backup
on:
  schedule:
    - cron: "0 2 * * *"
  workflow_dispatch: {}
permissions:
  contents: read
jobs:
  backup:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: pnpm
      - run: pnpm install --frozen-lockfile
      - run: pnpm db:backup
        env:
          MIGRATION_DATABASE_URL: ${{ secrets.BACKUP_DATABASE_URL }}
          BACKUP_RETENTION_DAYS: "1"
      - uses: actions/upload-artifact@v4
        with:
          name: db-backup-${{ github.run_id }}
          path: apps/api/.backups/*.dump
          retention-days: 30
```

Also run `pnpm db:backup` before `pnpm db:migrate` in any release process:

```bash
pnpm db:backup && pnpm db:migrate && pnpm db:status
```

## Restore drill (run quarterly, and after changing the schema)

Prove the dump restores; do not wait for an incident to find out it does not.

1. Create a **scratch** database: a second Supabase project or a local
   PostgreSQL instance. Never point the drill at production.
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
6. Supabase Auth users are not in the dump. Recreate/invite them, or restore
   them with Supabase's own tooling.
