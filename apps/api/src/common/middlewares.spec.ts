import { EventEmitter } from 'node:events';
import type { ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import {
  CORRELATION_ID_HEADER,
  correlationIdMiddleware,
  requestLoggingMiddleware,
  resolveCorrelationId,
  userTenantContextMiddleware,
  type MiddlewareRequest,
} from './middlewares.js';
import {
  getCorrelationId,
  getRequestContext,
  updateRequestContext,
} from './request-context.js';

function createMockReqRes(headers: Record<string, string> = {}) {
  const req = {
    method: 'POST',
    url: '/api/v1/properties?token=secret123&page=1',
    headers,
    socket: { remoteAddress: '127.0.0.1' },
  } as unknown as MiddlewareRequest;

  const responseHeaders: Record<string, string> = {};
  const emitter = new EventEmitter();
  const res = Object.assign(emitter, {
    statusCode: 201,
    setHeader: vi.fn((name: string, value: string) => {
      responseHeaders[name] = value;
    }),
  }) as unknown as ServerResponse;

  return { req, res, responseHeaders };
}

describe('API middlewares', () => {
  it('validates incoming correlation IDs and generates a UUID when invalid or absent', () => {
    expect(resolveCorrelationId({ 'x-correlation-id': 'req_abc-123' })).toBe(
      'req_abc-123',
    );
    expect(
      resolveCorrelationId({ 'x-correlation-id': 'bad value with spaces!' }),
    ).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveCorrelationId({})).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('sets X-Correlation-ID header and seeds user/tenant AsyncLocalStorage context', () => {
    const { req, res, responseHeaders } = createMockReqRes({
      'x-correlation-id': 'cid-test-42',
      'x-organization-id': 'org-99',
      'user-agent': 'vitest',
    });

    correlationIdMiddleware(req, res, () => {
      userTenantContextMiddleware(req, res, () => {
        expect(responseHeaders[CORRELATION_ID_HEADER]).toBe('cid-test-42');
        expect(getCorrelationId()).toBe('cid-test-42');
        expect(getRequestContext()).toMatchObject({
          correlationId: 'cid-test-42',
          requestedOrganizationId: 'org-99',
          method: 'POST',
          path: '/api/v1/properties?token=%5BREDACTED%5D&page=1',
        });

        updateRequestContext(
          { userId: 'user-1', organizationId: 'org-99', memberRole: 'owner' },
          req,
        );
        expect(req.requestContext?.userId).toBe('user-1');
      });
    });
  });

  it('logs request completion with correlation, user, and tenant context on finish', () => {
    const { req, res } = createMockReqRes({
      'x-correlation-id': 'cid-log-1',
      'x-organization-id': 'org-1',
    });

    correlationIdMiddleware(req, res, () => {
      userTenantContextMiddleware(req, res, () => {
        requestLoggingMiddleware(req, res, () => {
          updateRequestContext(
            { userId: 'u-123', organizationId: 'org-1' },
            req,
          );
        });
      });
    });

    expect(() => res.emit('finish')).not.toThrow();
  });
});
