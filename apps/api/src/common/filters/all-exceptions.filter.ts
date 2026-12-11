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
import { captureServerException } from '../sentry.js';

interface RequestLike extends RequestWithContext {
  method?: string;
  url?: string;
  originalUrl?: string;
  raw?: RequestWithContext['raw'] & {
    method?: string;
    url?: string;
  };
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(
    private readonly httpAdapterHost: HttpAdapterHost,
    private readonly isProduction = false,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestLike>();
    const response = ctx.getResponse<unknown>();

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

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const rawMessage =
      exception instanceof Error
        ? exception.message
        : typeof exception === 'string'
          ? exception
          : 'Internal server error';

    const publicMessage =
      exception instanceof HttpException
        ? exception.message
        : this.isProduction
          ? 'Internal server error'
          : rawMessage;

    const meta = [
      correlationId ? `cid=${correlationId}` : null,
      reqCtx?.userId ? `user=${reqCtx.userId}` : null,
      reqCtx?.organizationId ? `org=${reqCtx.organizationId}` : null,
    ]
      .filter(Boolean)
      .join(' ');

    this.logger.error(
      `Unhandled exception on ${method} ${path} -> ${status}: ${rawMessage}${meta ? ` (${meta})` : ''}`,
      exception instanceof Error ? exception.stack : undefined,
    );
    captureServerException(exception, status);

    const body = {
      statusCode: status,
      error:
        status === HttpStatus.INTERNAL_SERVER_ERROR
          ? 'Internal Server Error'
          : 'Error',
      message: publicMessage,
      timestamp: new Date().toISOString(),
      path,
      ...(correlationId ? { correlationId } : {}),
    };

    httpAdapter.reply(response, body, status);
  }
}
