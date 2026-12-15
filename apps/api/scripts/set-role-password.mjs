import {
  createMigrationClient,
  loadApiEnv,
  resolveAppDbRole,
  resolveMigrationDatabaseUrl,
} from './db-client.mjs';

/** Decoded password embedded in a postgres URL, or null if unparseable. */
function urlPassword(connectionString) {
  try {
    return decodeURIComponent(new URL(connectionString).password) || null;
  } catch (e) {
    console.error(
      `Error occurred while parsing password from connectionString: ${e}`,
    );
    return null;
  }
}

async function main() {
  loadApiEnv();

  const password = process.env.APP_DB_PASSWORD?.trim();
  if (!password) {
    throw new Error('APP_DB_PASSWORD is required. See apps/api/.env.example.');
  }
  if (password === 'nexestate_app' && process.env.NODE_ENV === 'production') {
    throw new Error(
      'APP_DB_PASSWORD is still the public repository default; refusing to set it in production. Choose a long random value.',
    );
  }

  const role = resolveAppDbRole();
  // Utility statements do not accept bind parameters; escape the literal and
  // quote the validated identifier.
  const escaped = password.replaceAll("'", "''");
  const quotedRole = `"${role}"`;
  const client = createMigrationClient(resolveMigrationDatabaseUrl());

  try {
    console.log(`Connecting to set the ${role} password...`);
    // Connect explicitly. A query on a fresh pg client queues behind an
    // implicit connect, and on pg 8.x a failure there can leave the promise
    // unsettled: the process then exits 0 and the catch/finally never run.
    await client.connect();
    // Rotate only the password. Privilege attributes (SUPERUSER, BYPASSRLS,
    // REPLICATION, CREATEDB, CREATEROLE) require superuser rights that
    // Supabase's `postgres` role does not have; migration 002 already fixes the
    // role's attributes.
    console.log(`ESCAPED: ${escaped}`);
    const response = await client.query(
      `ALTER ROLE ${quotedRole} WITH PASSWORD '${escaped}'`,
    );
    console.log(`Updated ${role} password: ${JSON.stringify(response)}`);
  } finally {
    await client.end().catch(() => {});
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  console.log(`PASSWORD: ${password}`);
  console.log(`DATABASE_URL: ${databaseUrl}`);
  console.log(`DATABASE_PASSWORD: ${urlPassword(databaseUrl)}`);
  if (databaseUrl && urlPassword(databaseUrl) !== password) {
    console.warn(
      'Warning: DATABASE_URL still embeds a different password than APP_DB_PASSWORD.\n' +
        'Update the runtime DATABASE_URL to use the new password, or the API will fail to authenticate.',
    );
  }
}

main().catch((error) => {
  console.error(
    `Failed to rotate the database role password: ${
      error instanceof Error ? error.message : error
    }`,
  );
  process.exitCode = 1;
});
