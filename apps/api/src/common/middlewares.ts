import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Logger } from '@nestjs/common';
import { IMPERSONATION_HEADER } from '../impersonation/impersonation.constants.js';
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

function extractClientIp(req: MiddlewareRequest): string {
  const forwarded = readHeader(req.headers, 'x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  if (typeof req.ip === 'string' && req.ip.length > 0) {
    return req.ip;
  }
  return req.socket?.remoteAddress || 'unknown';
}

function sanitizeLogPath(rawUrl: string | undefined): string {
  if (!rawUrl) return '/';
  const queryIdx = rawUrl.indexOf('?');
  if (queryIdx === -1) return rawUrl;
  const pathname = rawUrl.slice(0, queryIdx);
  const params = new URLSearchParams(rawUrl.slice(queryIdx + 1));
  for (const key of Array.from(params.keys())) {
    if (/(token|secret|password|code|key)/i.test(key)) {
      params.set(key, '[REDACTED]');
    }
  }
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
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
    ip: extractClientIp(req),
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
    if (statusCode >= 500) {
      httpLogger.error(line);
    } else if (statusCode >= 400) {
      httpLogger.warn(line);
    } else if (path.endsWith('/health')) {
      httpLogger.debug(line);
    } else {
      httpLogger.log(line);
    }
  });

  next();
}
