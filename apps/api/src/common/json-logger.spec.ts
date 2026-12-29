import { describe, expect, it } from 'vitest';
import { JsonLogger, sanitizeLogValue } from './json-logger.js';
import { requestContextStorage } from './request-context.js';

function collectLogger(options?: {
  level?: string;
  service?: string;
  environment?: string;
}) {
  const lines: Array<{ level: string; parsed: Record<string, unknown> }> = [];
  const logger = new JsonLogger({
    service: options?.service ?? 'nexestate-api',
    environment: options?.environment ?? 'test',
    level: options?.level ?? 'info',
    now: () => new Date('2026-01-02T03:04:05.000Z'),
    writeLine: (level, line) => {
      lines.push({
        level,
        parsed: JSON.parse(line) as Record<string, unknown>,
      });
    },
  });
  return { logger, lines };
}

describe('JsonLogger', () => {
  it('writes one JSON object per line with service, ALS request context, and metadata', () => {
    const { logger, lines } = collectLogger();
    requestContextStorage.run(
      {
        correlationId: 'cid-log-1',
        method: 'POST',
        path: '/api/v1/properties',
        userId: 'user-1',
        organizationId: 'org-1',
        memberRole: 'owner',
        startedAt: Date.now(),
      },
      () => {
        logger.log(
          'request completed',
          {
            event: 'http_request',
            statusCode: 201,
            durationMs: 42,
            apiToken: 'must-not-leak',
            nested: { password: 'also-hidden', visible: 'ok' },
          },
          'HTTP',
        );
      },
    );

    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('info');
    expect(lines[0]?.parsed).toMatchObject({
      timestamp: '2026-01-02T03:04:05.000Z',
      level: 'info',
      service: 'nexestate-api',
      environment: 'test',
      context: 'HTTP',
      message: 'request completed',
      correlationId: 'cid-log-1',
      method: 'POST',
      path: '/api/v1/properties',
      userId: 'user-1',
      organizationId: 'org-1',
      memberRole: 'owner',
      event: 'http_request',
      statusCode: 201,
      durationMs: 42,
      apiToken: '[REDACTED]',
      nested: { password: '[REDACTED]', visible: 'ok' },
    });
  });

  it('serializes errors with stack traces and respects the configured level', () => {
    const { logger, lines } = collectLogger({ level: 'error' });
    logger.debug('ignored debug');
    logger.log('ignored info');
    logger.warn('ignored warn');
    logger.error(new Error('boom'), 'Bootstrap');

    expect(lines).toHaveLength(1);
    expect(lines[0]?.level).toBe('error');
    expect(lines[0]?.parsed).toMatchObject({
      level: 'error',
      context: 'Bootstrap',
      message: 'boom',
    });
    expect(lines[0]?.parsed.stack).toContain('Error: boom');
  });

  it('serializes non-plain log data and redacts sensitive keys', () => {
    const error = new Error('api failed');
    expect(
      sanitizeLogValue({ authorization: 'Bearer x', nested: [error] }),
    ).toEqual({
      authorization: '[REDACTED]',
      nested: [{ name: 'Error', message: 'api failed', stack: error.stack }],
    });
    const { logger, lines } = collectLogger();
    logger.error('failed', error, 'Worker');
    expect(lines[0]?.parsed.data).toEqual([
      { name: 'Error', message: 'api failed', stack: error.stack },
    ]);
  });
});

describe('JsonLogger redaction hardening', () => {
  it('redacts sensitive strings in nested metadata and error objects', () => {
    const { logger, lines } = collectLogger();
    const error = new Error('failed Bearer err-token');
    logger.log('safe message', {
      note: 'Bearer meta-token',
      nested: { url: 'https://db.example.com?token=query-secret' },
      error,
    });
    const line = lines[0]?.parsed;
    expect(JSON.stringify(line)).not.toContain('meta-token');
    expect(JSON.stringify(line)).not.toContain('err-token');
    expect(JSON.stringify(line)).not.toContain('query-secret');
  });

  it('does not let metadata overwrite ALS request context fields', () => {
    const { logger, lines } = collectLogger();
    requestContextStorage.run(
      {
        correlationId: 'cid-1',
        method: 'GET',
        path: '/api/v1/orders',
        userId: 'real-user',
        organizationId: 'real-org',
        startedAt: Date.now(),
      },
      () => {
        logger.log('request', {
          userId: 'spoofed',
          method: 'POST',
          path: '/spoofed',
          organizationId: 'spoofed-org',
        });
      },
    );
    expect(lines[0]?.parsed).toMatchObject({
      userId: 'real-user',
      organizationId: 'real-org',
      method: 'GET',
      path: '/api/v1/orders',
    });
  });

  it('suppresses fatal logs when LOG_LEVEL=silent', () => {
    const { logger, lines } = collectLogger({ level: 'silent' });
    logger.fatal('should not appear');
    expect(lines).toHaveLength(0);
  });
});
