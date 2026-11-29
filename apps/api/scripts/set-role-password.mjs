import {
  createMigrationClient,
  loadApiEnv,
  resolveAppDbRole,
  resolveMigrationDatabaseUrl,
} from './db-client.mjs';

loadApiEnv();

const password = process.env.APP_DB_PASSWORD?.trim();
if (!password) {
  throw new Error('APP_DB_PASSWORD is required. See apps/api/.env.example.');
}
if (password === 'nexestate_app' && process.env.NODE_ENV === 'production') {
  console.warn(
    'WARNING: APP_DB_PASSWORD is still the repository default. Rotate it before deploying.',
  );
}

const role = resolveAppDbRole();
// Utility statements do not accept bind parameters; escape the literal and
// quote the validated identifier.
const escaped = password.replaceAll("'", "''");
const quotedRole = `"${role}"`;
const client = createMigrationClient(resolveMigrationDatabaseUrl());

try {
  await client.query(
    `ALTER ROLE ${quotedRole} WITH
       LOGIN
       NOSUPERUSER
       NOCREATEDB
       NOCREATEROLE
       NOREPLICATION
       NOBYPASSRLS
       PASSWORD '${escaped}'`,
  );
  console.log(`Updated ${role} password.`);
} finally {
  await client.end();
}
