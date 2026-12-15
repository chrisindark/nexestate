import * as Sentry from '@sentry/browser';

export interface ApiErrorContext {
  method: string;
  url: string;
  status?: number | null;
  correlationId?: string | null;
  organizationId?: string | null;
}

export interface ApiErrorScope {
  tags: Record<string, string>;
  context: { api: { path: string } };
}

function withoutQuery(url: string): string {
  const queryIndex = url.indexOf('?');
  return queryIndex === -1 ? url : url.slice(0, queryIndex);
}

/** Builds the non-sensitive scope data attached to an API client error. */
export function buildApiErrorScope(context: ApiErrorContext): ApiErrorScope {
  const tags: Record<string, string> = {
    source: 'api_client',
    'http.method': context.method,
  };
  if (context.status != null) {
    tags['http.status_code'] = String(context.status);
  }
  if (context.correlationId) {
    tags.correlation_id = context.correlationId;
  }
  if (context.organizationId) {
    tags.organization_id = context.organizationId;
  }
  return { tags, context: { api: { path: withoutQuery(context.url) } } };
}

/**
 * Reports failures from the shared API client. The SDK is a no-op when no DSN
 * is configured, so callers do not need to know whether Sentry is enabled.
 */
export function captureApiError(
  error: unknown,
  context: ApiErrorContext,
): void {
  const scopeData = buildApiErrorScope(context);
  Sentry.withScope((scope) => {
    for (const [key, value] of Object.entries(scopeData.tags)) {
      scope.setTag(key, value);
    }
    scope.setContext('api', scopeData.context.api);
    Sentry.captureException(error);
  });
}
