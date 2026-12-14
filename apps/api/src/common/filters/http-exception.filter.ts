import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { AuditEventInput } from '../../audit/audit.types.js';
import { QuotaExceededException } from '../../quotas/quota-exceeded.exception.js';
import { sanitizeLogPath } from '../log-sanitizer.js';
import {
  extractCorrelationIdFromRequest,
  getRequestContext,
  type RequestWithContext,
} from '../request-context.js';

interface RequestLike extends RequestWithContext {
  method?: string;
  url?: string;
  originalUrl?: string;
  raw?: RequestWithContext['raw'] & {
    method?: string;
    url?: string;
  };
}

@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    /**
     * Optional post-rollback audit emitter for quota rejections. Runs here —
     * after the caller's transaction has rolled back and released its pooled
     * connection — because emitting inside `assertCanCreate` both deadlocks
     * at production pool sizes and would be rolled back with the request.
     */
    private readonly recordAudit?: (input: AuditEventInput) => Promise<void>,
  ) {}

  async catch(exception: HttpException, host: ArgumentsHost): Promise<void> {
    if (exception instanceof QuotaExceededException && this.recordAudit) {
      try {
        await this.recordAudit({
          category: 'quota',
          action: 'quota.exceeded',
          organizationId: exception.organizationId,
          resourceType: 'quota',
          resourceId: exception.details.resource,
          metadata: {
            resource: exception.details.resource,
            limit: exception.details.limit,
            used: exception.details.used,
            plan: exception.details.plan,
          },
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Failed to record quota audit event (org=${exception.organizationId}): ${message}`,
        );
      }
    }
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestLike>();
    const response = ctx.getResponse<unknown>();

    const status = exception.getStatus();
    const exceptionResponse = exception.getResponse();
    const correlationId = extractCorrelationIdFromRequest(request);
    const reqCtx =
      request?.requestContext ??
      request?.raw?.requestContext ??
      getRequestContext();

    const path = sanitizeLogPath(
      request?.originalUrl ??
        request?.url ??
        request?.raw?.url ??
        httpAdapter.getRequestUrl(request),
    );
    const method = request?.method ?? request?.raw?.method ?? 'HTTP';

    const basePayload =
      typeof exceptionResponse === 'object' && exceptionResponse !== null
        ? { ...(exceptionResponse as Record<string, unknown>) }
        : {
            statusCode: status,
            message: exceptionResponse,
          };

    const body = {
      statusCode: status,
      ...basePayload,
      timestamp: new Date().toISOString(),
      path,
      ...(correlationId ? { correlationId } : {}),
    };

    const messageText = Array.isArray(body.message)
      ? body.message.join(', ')
      : String(body.message ?? exception.message);
    const meta = [
      correlationId ? `cid=${correlationId}` : null,
      reqCtx?.userId ? `user=${reqCtx.userId}` : null,
      reqCtx?.organizationId ? `org=${reqCtx.organizationId}` : null,
    ]
      .filter(Boolean)
      .join(' ');

    const logLine = `${method} ${path} -> ${status}: ${messageText}${meta ? ` (${meta})` : ''}`;
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(logLine, exception.stack);
    } else {
      this.logger.warn(logLine);
    }

    httpAdapter.reply(response, body, status);
  }
}
