import { loadApiEnv } from './db-client.mjs';

/**
 * Manual smoke test for the *Supabase Auth* mail path (custom SMTP → Brevo),
 * which is configured in the Supabase dashboard rather than in this env file.
 *
 * Usage:
 *   pnpm --filter api run mail:test:auth -- you@example.com
 *
 * It triggers a magic-link email (POST /auth/v1/otp with create_user:false) for
 * an existing Auth user. It does not create users, change passwords, or expose
 * the link — the point is only to make Supabase send one real email through the
 * configured SMTP so delivery can be confirmed in the inbox.
 *
 * A 2xx means Supabase accepted the request. Actual SMTP failures are reported
 * in the Supabase dashboard (Authentication → Logs), not in this response.
 */
loadApiEnv();

const baseUrl = (process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
const secretKey = (
  process.env.SUPABASE_SECRET_KEY ??
  process.env.SUPABASE_SERVICE_ROLE_KEY ??
  ''
).trim();
const email = (process.argv.slice(2).filter((arg) => arg !== '--')[0] ?? '')
  .trim()
  .toLowerCase();

if (!baseUrl || !secretKey) {
  console.error(
    'SUPABASE_URL and SUPABASE_SECRET_KEY must be set in apps/api/.env.',
  );
  process.exit(1);
}
if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
  console.error(
    'Usage: pnpm --filter api run mail:test:auth -- you@example.com',
  );
  process.exit(1);
}

const headers = {
  apikey: secretKey,
  Authorization: `Bearer ${secretKey}`,
  'Content-Type': 'application/json',
};

/** Supabase only sends auth mail to existing users; find the account first. */
async function findUser(targetEmail) {
  const perPage = 200;
  for (let page = 1; page <= 10; page += 1) {
    const response = await fetch(
      `${baseUrl}/auth/v1/admin/users?page=${page}&per_page=${perPage}`,
      { headers, signal: AbortSignal.timeout(15_000) },
    );
    if (!response.ok) {
      throw new Error(
        `Listing Auth users failed: HTTP ${response.status} ${await response.text()}`,
      );
    }
    const body = await response.json();
    const users = Array.isArray(body?.users) ? body.users : [];
    const match = users.find(
      (user) => (user?.email ?? '').toLowerCase() === targetEmail,
    );
    if (match) return match;
    if (users.length < perPage) return null;
  }
  return null;
}

let user;
try {
  user = await findUser(email);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}

if (!user) {
  console.error(
    `No Supabase Auth user with email ${email}. Pass the address of an existing account (supabase-js signup creates one), or sign up that address in the app first.`,
  );
  process.exit(1);
}

const response = await fetch(`${baseUrl}/auth/v1/otp`, {
  method: 'POST',
  headers,
  body: JSON.stringify({ email, create_user: false }),
  signal: AbortSignal.timeout(15_000),
});

if (!response.ok) {
  const detail = await response.text().catch(() => '');
  console.error(
    `Supabase rejected the magic-link request: HTTP ${response.status}${
      detail ? `: ${detail.slice(0, 300)}` : ''
    }`,
  );
  if (response.status >= 500) {
    console.error(
      'A 5xx here usually means the SMTP handshake or credentials are wrong — check Authentication → Logs and the Supabase SMTP settings (host smtp-relay.brevo.com:587, username = Brevo login email, password = Brevo SMTP key).',
    );
  }
  process.exit(1);
}

console.log(
  `Supabase accepted a magic-link email for ${email}${
    user.email_confirmed_at ? '' : ' (account is not email-confirmed yet)'
  }.`,
);
console.log(
  'Check that inbox (and spam). If nothing arrives, see Authentication → Logs in the Supabase dashboard for the SMTP error.',
);
