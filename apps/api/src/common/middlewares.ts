import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from '@nestjs/common';
import { IMPERSONATION_HEADER } from '../impersonation/impersonation.constants.js';
import { resolveClientIp } from './client-ip.js';
import { sanitizeLogPath } from './log-sanitizer.js';
import {
  requestContextStorage,
  type RequestContext,
} from './request-context.js';

export const SAFE_CORRELATION_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
export const CORRELATION_ID_HEADER = 'X-Correlation-ID';

const httpLogger = new Logger('HTTP');

export interface MiddlewareRequest extends IncomingMessage {
  correlationId?: string;
  requestContext?: RequestContext;
  originalUrl?: string;
  ip?: string;
}

function readHeader(
  headers: IncomingMessage['headers'],
  name: string,
): string | undefined {
  const raw = headers[name.toLowerCase()];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function resolveCorrelationId(
  headers: IncomingMessage['headers'],
): string {
  const candidate =
    readHeader(headers, 'x-correlation-id') ??
    readHeader(headers, 'x-request-id');
  if (candidate && SAFE_CORRELATION_ID_RE.test(candidate)) {
    return candidate;
  }
  return crypto.randomUUID();
}

/**
 * Assigns a validated or generated correlation ID to each request/response pair.
 */
export function correlationIdMiddleware(
  req: MiddlewareRequest,
  res: ServerResponse,
  next: () => void,
): void {
  const correlationId = resolveCorrelationId(req.headers);
  req.correlationId = correlationId;
  res.setHeader(CORRELATION_ID_HEADER, correlationId);
  next();
}

/**
 * Seeds per-request user & tenant AsyncLocalStorage context from incoming
 * request metadata; guards enrich this store once auth & workspace resolve.
 */
export function userTenantContextMiddleware(
  req: MiddlewareRequest,
  _res: ServerResponse,
  next: () => void,
): void {
  const correlationId = req.correlationId ?? resolveCorrelationId(req.headers);
  const context: RequestContext = {
    correlationId,
    method: req.method ?? 'GET',
    path: sanitizeLogPath(req.originalUrl ?? req.url),
    ip: resolveClientIp(req),
    userAgent: readHeader(req.headers, 'user-agent'),
    requestedOrganizationId: readHeader(
      req.headers,
      'x-organization-id',
    )?.slice(0, 36),
    impersonationId: readHeader(req.headers, IMPERSONATION_HEADER)?.slice(
      0,
      64,
    ),
    startedAt: Date.now(),
  };

  req.requestContext = context;
  requestContextStorage.enterWith(context);
  next();
}

/**
 * Logs completed HTTP requests with correlation ID, duration, status, user,
 * and resolved tenant context.
 */
export function requestLoggingMiddleware(
  req: MiddlewareRequest,
  res: ServerResponse,
  next: () => void,
): void {
  const startedAt = req.requestContext?.startedAt ?? Date.now();
  const method = req.method ?? 'GET';
  const path =
    req.requestContext?.path ?? sanitizeLogPath(req.originalUrl ?? req.url);

  res.once('finish', () => {
    const ctx = req.requestContext;
    const correlationId = ctx?.correlationId ?? req.correlationId ?? 'unknown';
    const durationMs = Date.now() - startedAt;
    const statusCode = res.statusCode;

    const contextParts = [
      `cid=${correlationId}`,
      `status=${statusCode}`,
      `duration=${durationMs}ms`,
    ];
    if (ctx?.userId) {
      contextParts.push(`user=${ctx.userId}`);
    }
    if (ctx?.actorUserId) {
      contextParts.push(`actor=${ctx.actorUserId}`);
    }
    if (ctx?.organizationId) {
      contextParts.push(`org=${ctx.organizationId}`);
    } else if (ctx?.requestedOrganizationId) {
      contextParts.push(`requestedOrg=${ctx.requestedOrganizationId}`);
    }

    const line = `${method} ${path} (${contextParts.join(' ')})`;
    const metadata = {
      event: 'http_request',
      method,
      path,
      statusCode,
      durationMs,
      ...(ctx?.userId ? { userId: ctx.userId } : {}),
      ...(ctx?.actorUserId ? { actorUserId: ctx.actorUserId } : {}),
      ...(ctx?.organizationId ? { organizationId: ctx.organizationId } : {}),
      ...(ctx?.requestedOrganizationId
        ? { requestedOrganizationId: ctx.requestedOrganizationId }
        : {}),
    };
    if (statusCode >= 500) {
      httpLogger.error(line, metadata);
    } else if (statusCode >= 400) {
      httpLogger.warn(line, metadata);
    } else if (path.endsWith('/health')) {
      httpLogger.debug(line, metadata);
    } else {
      httpLogger.log(line, metadata);
    }
  });

  next();
}
