import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  correlationId: string;
  method: string;
  path: string;
  ip?: string;
  userAgent?: string;
  requestedOrganizationId?: string;
  impersonationId?: string;
  userId?: string;
  actorUserId?: string;
  organizationId?: string;
  memberRole?: string;
  startedAt: number;
}

export interface RequestWithContext {
  correlationId?: string;
  requestContext?: RequestContext;
  raw?: {
    correlationId?: string;
    requestContext?: RequestContext;
  };
}

export const requestContextStorage = new AsyncLocalStorage<RequestContext>();

export function getRequestContext(): RequestContext | undefined {
  return requestContextStorage.getStore();
}

export function getCorrelationId(): string | undefined {
  return requestContextStorage.getStore()?.correlationId;
}

export function updateRequestContext(
  patch: Partial<RequestContext>,
  request?: RequestWithContext,
): void {
  const store =
    requestContextStorage.getStore() ??
    request?.requestContext ??
    request?.raw?.requestContext;
  if (!store) return;
  Object.assign(store, patch);
}

export function extractCorrelationIdFromRequest(
  request: RequestWithContext | undefined,
): string | undefined {
  return (
    request?.correlationId ??
    request?.requestContext?.correlationId ??
    request?.raw?.correlationId ??
    request?.raw?.requestContext?.correlationId ??
    getCorrelationId()
  );
}
