# Transactional Mail & Auth SMTP Setup (Brevo, ₹0 Tier)

Zero-budget transactional mail setup using [Brevo](https://www.brevo.com/) free tier (300 emails/day). The NestJS API (`apps/api/src/mail/mail.service.ts`) sends via Brevo's HTTP v3 API (`https://api.brevo.com/v3/smtp/email`) with zero extra npm dependencies and gracefully skips (logs warning, never throws) when unconfigured.

Two independent mail paths send from this project, and they use **different Brevo secrets**. Mixing them up is the most common failure mode:

| Path | Secret | Format | Sends |
| --- | --- | --- | --- |
| App mail: `MailService` (HTTP API) | `BREVO_API_KEY` | v3 API key, `xkeysib-...` | Approval/revocation notices; receipts, support replies later |
| Supabase Auth mail: confirmation, password reset, magic link | Brevo **SMTP key**, entered in the Supabase dashboard (not an env var) | SMTP key, `xsmtpsib-...` | Auth emails only |

Both live under Brevo's **SMTP & API**: the API key on the **API Keys** tab, the SMTP key on the **SMTP** tab.

---

## 1. Create a Brevo Account & Verify One Sender Email

1. Sign up for a free Brevo account at `https://app.brevo.com/`.
2. Go to **Senders, Domains & Dedicated IPs → Senders → Add a sender**.
3. Enter your sender name (e.g. `Nexestate`) and a real email address you control (e.g. a Gmail/workspace mailbox).
4. Click the verification link sent to that mailbox so the sender status is **Verified**.

> **No-domain caveat:** On the free plan without a custom domain, a single verified sender email works immediately for testing and low-volume transactional email, **but inbox placement is best-effort** (messages may land in Spam/Promotions for external recipients) until a custom domain with SPF/DKIM/DMARC authentication is configured (see Section 6).

---

## 2. Generate a Brevo v3 API Key

1. In Brevo, click your profile menu (top-right) → **SMTP & API → API Keys**.
2. Click **Generate a new API key**, name it (e.g. `nexestate-api`), and copy the `xkeysib-...` key immediately (it is shown only once).

> **Note:** Keep this **API key** separate from your **SMTP key** (Section 5). Brevo's HTTP API uses the `api-key` header (`BREVO_API_KEY`); Supabase Auth SMTP uses an SMTP key.

---

## 3. Configure Environment Variables

Set these four variables in **all three places** (never commit secret values):

| Variable | Description | Example |
| --- | --- | --- |
| `BREVO_API_KEY` | Brevo v3 API key (`xkeysib-...`) | *(secret)* |
| `MAIL_FROM_EMAIL` | Exact verified sender email from Section 1 | `nexestate.alerts@gmail.com` |
| `MAIL_FROM_NAME` | Display name shown to recipients | `Nexestate` |
| `MAIL_REPLY_TO_EMAIL` | Reply-To address (also used as support ticket inbox fallback) | `nexestate.alerts@gmail.com` |

Where to set them:
1. **Local API (`apps/api/.env.development` or `.env.local` / `.env`)** — used by `pnpm dev:api` and `mail:test`.
2. **Local Docker stack (root `.env.local` / `.env`)** — passed into the `api` container by `compose.yaml` via `env_file`.
3. **Production API (Vercel → `api` project → Settings → Environment Variables)** — mark `BREVO_API_KEY` as sensitive, set for Production (and Preview if desired), then redeploy.

---

## 4. Smoke-Test Transactional Delivery

With `BREVO_API_KEY` and `MAIL_FROM_EMAIL` set in the API env files, run:

```bash
pnpm --filter api run mail:test -- you@example.com
```

Expected output:

```text
Test mail sent to you@example.com (messageId <...>).
```

Verify the email arrives (check Spam if testing without a custom domain) and check Brevo → **Transactional → Logs** for the delivery event.

**Support ticket notifications:** when a user submits a ticket in `/help`, `SupportService` saves it (migration `024_support_tickets.sql`) and emails the support inbox — `MAIL_REPLY_TO_EMAIL`, falling back to `MAIL_FROM_EMAIL` — with Reply-To set to the customer, so replying to the notification answers the customer. Ticket contents (subject, message, org/user IDs, route, app version, correlation ID, support-access consent) are in that email; tickets are also listed per-workspace in `/help` and for platform admins in `/admin/support`. If both mail addresses are unset the ticket is still saved and a warning is logged.

---

## 5. Point Supabase Auth Emails at Brevo SMTP

Account confirmation, password reset, and workspace invite emails are sent by Supabase Auth directly, not the NestJS `MailService`. Route them through Brevo so you don't hit Supabase's restrictive built-in rate limit:

1. In Brevo, go to **SMTP & API → SMTP** (tab next to API Keys) and generate an **SMTP key** (different from the v3 API key in Section 2). Note your **SMTP Login** (usually your Brevo account email) and **SMTP Server** (`smtp-relay.brevo.com`, port `587`).
2. Open **Supabase Dashboard → your project → Authentication → Emails (SMTP Settings)**.
3. Enable **Custom SMTP** and fill in:
   - **Sender email:** exact verified sender email from Section 1
   - **Sender name:** `Nexestate`
   - **Host:** `smtp-relay.brevo.com`
   - **Port:** `587`
   - **Username:** Brevo SMTP login
   - **Password:** Brevo **SMTP key** (not the HTTP API key)
4. Save.
5. Verify from the terminal — this triggers one real magic-link email through the configured SMTP:

   ```bash
   pnpm --filter api run mail:test:auth -- you@example.com
   ```

   The script looks the account up first and refuses (without creating anyone)
   if that address has never signed up, then calls `POST /auth/v1/otp` with
   `create_user: false`. It never prints the link. A 2xx means Supabase accepted
   the request and handed it to SMTP; the actual handshake result is in
   **Authentication → Logs**, which is where to look if nothing arrives. A 5xx
   from the script is almost always wrong SMTP credentials — typically the v3
   API key pasted instead of the SMTP key.

You can also trigger a real password reset from the app and check Brevo's
**Transactional → Logs**.

---

## 6. Deferred: Custom Domain Checklist (SPF / DKIM / DMARC)

When Nexestate gets a custom domain (e.g. `nexestate.in`), complete domain authentication in Brevo before inviting external paying customers:

- [ ] Brevo → **Senders, Domains & Dedicated IPs → Domains → Add a domain**.
- [ ] Add Brevo's **DKIM** TXT/CNAME records to your DNS provider and verify.
- [ ] Add/merge Brevo's **SPF** (`include:spf.brevo.com`) into your domain's `v=spf1` TXT record.
- [ ] Add a **DMARC** TXT record at `_dmarc.<yourdomain>` (start with `v=DMARC1; p=none; rua=mailto:<dmarc-inbox>` and tighten to `p=quarantine` / `p=reject` once aligned).
- [ ] Update `MAIL_FROM_EMAIL`, `MAIL_REPLY_TO_EMAIL`, and Supabase Custom SMTP **Sender email** to `@<yourdomain>` (e.g. `noreply@<yourdomain>` / `support@<yourdomain>`).

---

## 7. Troubleshooting

| Symptom | Cause |
| --- | --- |
| HTTP 401 `Key not found` | SMTP key pasted into `BREVO_API_KEY`; generate a v3 API key (`xkeysib-...`) |
| HTTP 400 `sender not valid` | `MAIL_FROM_EMAIL` is not a verified Brevo sender (a domain you don't own can't be verified) |
| Mail logged as *skipped* | `BREVO_API_KEY` or `MAIL_FROM_EMAIL` empty — expected in local dev |
| `mail:test:auth` says no Auth user | Supabase only mails existing accounts; sign the address up in the app first |
| Auth mail never arrives | Custom SMTP off, wrong password (v3 key instead of SMTP key), unverified sender, or the auth-email rate limit — check **Authentication → Logs** |
| App mail lands in spam | No domain/SPF/DKIM alignment yet; best-effort until Section 6 is done |

`MAIL_REPLY_TO_EMAIL` does not need verification, but replies are lost if the
mailbox doesn't exist — point it at an inbox you actually read until the domain
exists.
