import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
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

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: HttpException, host: ArgumentsHost): void {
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
