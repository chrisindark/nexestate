import { API_BASE, apiFetch, handleResponse, type ApiFetchInit } from './api';
import type { components, operations, paths } from './openapi';

export type ApiPaths = paths;
export type ApiComponents = components;
export type ApiOperations = operations;
export type ApiSchemas = components['schemas'];

type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';
type MethodKey<PathItem> = {
  [K in HttpMethod]: NonNullable<PathItem[K & keyof PathItem]> extends never
    ? never
    : PathItem[K & keyof PathItem] extends undefined
      ? never
      : K;
}[HttpMethod];

type OperationOf<
  P extends keyof paths,
  M extends MethodKey<paths[P]>,
> = NonNullable<paths[P][M & keyof paths[P]]>;

type PathParamsOf<Op> = Op extends { parameters: { path: infer P } }
  ? [NonNullable<P>] extends [never]
    ? undefined
    : P
  : undefined;

type QueryParamsOf<Op> = Op extends { parameters: { query?: infer Q } }
  ? [NonNullable<Q>] extends [never]
    ? undefined
    : Q
  : undefined;

type BodyOf<Op> = Op extends {
  requestBody?: { content: { 'application/json': infer B } };
}
  ? [NonNullable<Op['requestBody']>] extends [never]
    ? undefined
    : B
  : undefined;

type RequestOptionsForMethod<
  P extends keyof paths,
  M extends MethodKey<paths[P]>,
> = Omit<ApiFetchInit, 'method' | 'body'> & {
  method: Uppercase<M & string>;
} & (PathParamsOf<OperationOf<P, M>> extends undefined
    ? { params?: never }
    : { params: PathParamsOf<OperationOf<P, M>> }) &
  (QueryParamsOf<OperationOf<P, M>> extends undefined
    ? { query?: never }
    : { query?: QueryParamsOf<OperationOf<P, M>> }) &
  (BodyOf<OperationOf<P, M>> extends undefined
    ? { body?: never }
    : { body: BodyOf<OperationOf<P, M>> });

export type OpenApiRequestOptions<P extends keyof paths> = {
  [M in MethodKey<paths[P]>]: RequestOptionsForMethod<P, M>;
}[MethodKey<paths[P]>];

function interpolatePath(
  template: string,
  params?: Record<string, unknown>,
): string {
  if (!params) return template;
  return template.replace(/\{([^}]+)\}/g, (_, key: string) =>
    encodeURIComponent(String(params[key] ?? '')),
  );
}

function buildQueryString(query?: Record<string, unknown>): string {
  if (!query) return '';
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) {
      if (value.length > 0) {
        searchParams.set(key, value.map(String).join(','));
      }
      continue;
    }
    searchParams.set(key, String(value));
  }
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : '';
}

/**
 * Type-safe request helper backed by the generated OpenAPI `paths` schema
 * while preserving `apiFetch` auth, org headers, caching, and Sentry telemetry.
 */
export async function apiRequest<TResponse, P extends keyof paths>(
  path: P,
  options: OpenApiRequestOptions<P>,
): Promise<TResponse> {
  const { method, params, query, body, headers, ...fetchInit } = options as {
    method: string;
    params?: Record<string, unknown>;
    query?: Record<string, unknown>;
    body?: unknown;
    headers?: HeadersInit;
  } & ApiFetchInit;

  const resolvedPath = interpolatePath(String(path), params);
  const qs = buildQueryString(query);
  const resolvedHeaders = new Headers(headers);
  if (body !== undefined && !resolvedHeaders.has('Content-Type')) {
    resolvedHeaders.set('Content-Type', 'application/json');
  }

  const res = await apiFetch(`${API_BASE}${resolvedPath}${qs}`, {
    ...fetchInit,
    method,
    headers: resolvedHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  return handleResponse<TResponse>(res);
}
