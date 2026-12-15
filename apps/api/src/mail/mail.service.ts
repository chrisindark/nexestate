import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../config/configuration.js';
import type {
  TransactionalMailInput,
  TransactionalMailResult,
} from './mail.types.js';

const BREVO_SEND_ENDPOINT = 'https://api.brevo.com/v3/smtp/email';
const SEND_TIMEOUT_MS = 10_000;

/**
 * Transactional email via the Brevo HTTP API (no SDK dependency; the same
 * fetch pattern as the Supabase Admin calls). Provider choice is an
 * implementation detail behind this service — swapping Brevo for another
 * provider later, or authenticating a domain, is config/code-local here and
 * invisible to callers.
 *
 * Failure contract: never throws. Unconfigured mail (local dev) is logged
 * and reported as skipped; provider/network failures are logged and reported
 * as errors. Callers must be able to complete their flow either way.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly config: AppConfigService) {}

  private mailConfig() {
    return this.config.get('mail', { infer: true });
  }

  isConfigured(): boolean {
    const mail = this.mailConfig();
    return Boolean(mail?.brevoApiKey && mail?.fromEmail);
  }

  async sendTransactional(
    input: TransactionalMailInput,
  ): Promise<TransactionalMailResult> {
    const mail = this.mailConfig();
    if (!mail?.brevoApiKey || !mail?.fromEmail) {
      this.logger.warn(
        `Mail skipped (not configured: BREVO_API_KEY and MAIL_FROM_EMAIL required): "${input.subject}" to ${input.to}`,
      );
      return { delivered: false, skipped: true };
    }

    const replyTo = input.replyTo ?? mail.replyToEmail;
    const payload = {
      sender: { email: mail.fromEmail, name: mail.fromName },
      to: [{ email: input.to }],
      subject: input.subject,
      textContent: input.text,
      ...(input.html ? { htmlContent: input.html } : {}),
      ...(replyTo ? { replyTo: { email: replyTo } } : {}),
      ...(input.tags?.length ? { tags: input.tags } : {}),
    };

    try {
      const response = await fetch(BREVO_SEND_ENDPOINT, {
        method: 'POST',
        headers: {
          'api-key': mail.brevoApiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });

      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        // Brevo issues two different secrets: the v3 API key used here
        // (xkeysib-…) and the SMTP key (xsmtpsib-…) used only by SMTP
        // clients such as Supabase Auth. Pasting the SMTP key here is the
        // most common misconfiguration and surfaces as a bare 401.
        const hint =
          response.status === 401
            ? ' — BREVO_API_KEY must be the v3 API key (xkeysib-…), not the SMTP key (xsmtpsib-…)'
            : '';
        const error = `Brevo responded HTTP ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}${hint}`;
        this.logger.error(
          `Mail failed (${input.subject} to ${input.to}): ${error}`,
        );
        return { delivered: false, error };
      }

      const body = (await response.json().catch(() => ({}))) as {
        messageId?: string;
      };
      this.logger.log(
        `Mail sent: "${input.subject}" to ${input.to} (messageId ${body.messageId ?? 'unknown'})`,
      );
      return { delivered: true, messageId: body.messageId };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Mail send threw (${input.subject} to ${input.to}): ${message}`,
      );
      return { delivered: false, error: message };
    }
  }
}
