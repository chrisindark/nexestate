import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigService } from '../config/configuration.js';
import { MailService } from './mail.service.js';

function createService(mailOverrides: Record<string, unknown> = {}) {
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'mail') {
        return {
          brevoApiKey: 'test-brevo-key',
          fromEmail: 'hello@example.com',
          fromName: 'Nexestate',
          replyToEmail: undefined,
          ...mailOverrides,
        };
      }
      return undefined;
    }),
  };
  return new MailService(config as unknown as AppConfigService);
}

const input = {
  to: 'user@example.com',
  subject: 'Hello',
  text: 'Body text',
  tags: ['test'],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MailService', () => {
  it('skips without calling the provider when unconfigured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = createService({ brevoApiKey: undefined });

    await expect(service.sendTransactional(input)).resolves.toEqual({
      delivered: false,
      skipped: true,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(service.isConfigured()).toBe(false);
  });

  it('sends via the Brevo API and returns the message id', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ messageId: 'msg-123' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const service = createService({ replyToEmail: 'support@example.com' });

    await expect(service.sendTransactional(input)).resolves.toEqual({
      delivered: true,
      messageId: 'msg-123',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      RequestInit & { headers: Record<string, string> },
    ];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
    expect(init.headers['api-key']).toBe('test-brevo-key');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    expect(body).toMatchObject({
      sender: { email: 'hello@example.com', name: 'Nexestate' },
      to: [{ email: 'user@example.com' }],
      subject: 'Hello',
      textContent: 'Body text',
      replyTo: { email: 'support@example.com' },
      tags: ['test'],
    });
  });

  it('reports provider HTTP errors without throwing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => '{"message":"unauthorized"}',
      }),
    );
    const service = createService();

    const result = await service.sendTransactional(input);
    expect(result.delivered).toBe(false);
    expect(result.error).toContain('HTTP 401');
  });

  it('reports network failures without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNRESET')));
    const service = createService();

    await expect(service.sendTransactional(input)).resolves.toMatchObject({
      delivered: false,
      error: 'ECONNRESET',
    });
  });
});
