import { loadApiEnv } from './db-client.mjs';

/**
 * Manual smoke test for transactional mail (Brevo HTTP API — same payload
 * shape as MailService; scripts cannot import the TypeScript service).
 *
 * Usage:
 *   pnpm --filter api run mail:test -- you@example.com
 *
 * Requires BREVO_API_KEY and MAIL_FROM_EMAIL (a sender verified in Brevo)
 * in apps/api/.env. Never expose this as an HTTP endpoint.
 */
loadApiEnv();

const apiKey = process.env.BREVO_API_KEY?.trim();
const fromEmail = process.env.MAIL_FROM_EMAIL?.trim();
const fromName = process.env.MAIL_FROM_NAME?.trim() || 'Nexestate';
const to = (process.argv.slice(2).filter((arg) => arg !== '--')[0] ?? '').trim();

if (!apiKey || !fromEmail) {
  console.error(
    'BREVO_API_KEY and MAIL_FROM_EMAIL must be set in apps/api/.env (see apps/api/.env.example).',
  );
  process.exit(1);
}
if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) {
  console.error(
    'Usage: pnpm --filter api run mail:test -- you@example.com',
  );
  process.exit(1);
}

const response = await fetch('https://api.brevo.com/v3/smtp/email', {
  method: 'POST',
  headers: {
    'api-key': apiKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  },
  body: JSON.stringify({
    sender: { email: fromEmail, name: fromName },
    to: [{ email: to }],
    subject: 'Nexestate mail test',
    textContent:
      'This is a transactional mail smoke test from the Nexestate API (Brevo). If you received this, app mail works.',
    tags: ['mail-smoke-test'],
  }),
  signal: AbortSignal.timeout(10_000),
});

if (!response.ok) {
  const hint =
    response.status === 401
      ? ' — BREVO_API_KEY must be the v3 API key (xkeysib-…), not the SMTP key (xsmtpsib-…)'
      : '';
  console.error(
    `Brevo responded HTTP ${response.status}: ${await response.text()}${hint}`,
  );
  process.exit(1);
}

const body = await response.json().catch(() => ({}));
console.log(
  `Test mail sent to ${to} (messageId ${body.messageId ?? 'unknown'}).`,
);
