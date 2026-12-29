import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { OpenAPIObject } from '@nestjs/swagger';
import { describe, expect, it } from 'vitest';
import {
  deterministicOperationId,
  normalizeOpenApiDocument,
  OPENAPI_SCOPE_PREFIX,
  OPENAPI_SERVER_DESCRIPTION,
  OPENAPI_SERVER_URL,
} from './swagger.js';

const HTTP_METHODS = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
] as const;

type ExportedOperation = {
  operationId?: string;
  responses?: Record<string, { description?: string }>;
};

type ExportedSpec = {
  servers?: { url: string; description?: string }[];
  paths: Record<string, Record<string, ExportedOperation>>;
};

describe('OpenAPI export normalization', () => {
  it('creates deterministic, identifier-safe operation IDs', () => {
    expect(deterministicOperationId('LeasesController', 'findAll', 'v1')).toBe(
      'LeasesController_findAll_v1',
    );
    expect(deterministicOperationId('Controller', 'method')).toBe(
      'Controller_method',
    );
    expect(deterministicOperationId('', 'method', 'v1')).toBe('method_v1');
    expect(deterministicOperationId('Bad-Name', 'do:it', 'v1')).toBe(
      'Bad_Name_do_it_v1',
    );
  });

  it('scopes paths to /api/v1/*, fills response descriptions, and sets the canonical server', () => {
    const document = {
      openapi: '3.0.0',
      info: { title: 'Test', version: '1' },
      paths: {
        '/api/v1': {
          get: {
            operationId: 'Root',
            responses: { '200': { description: '' } },
          },
        },
        '/api/v1/items': {
          post: {
            operationId: 'Items_create_v1',
            responses: {
              '201': { description: '' },
              '400': { description: 'Bad request' },
            },
          },
        },
        '/api/docs': {
          get: {
            operationId: 'Docs',
            responses: { '200': { description: '' } },
          },
        },
      },
      components: {},
    } as unknown as OpenAPIObject;

    const normalized = normalizeOpenApiDocument(document) as ExportedSpec;

    expect(Object.keys(normalized.paths)).toEqual(['/api/v1/items']);
    expect(
      normalized.paths['/api/v1/items'].post.responses?.['201']?.description,
    ).toBe('HTTP 201 response');
    expect(
      normalized.paths['/api/v1/items'].post.responses?.['400']?.description,
    ).toBe('Bad request');
    expect(normalized.servers).toEqual([
      { url: OPENAPI_SERVER_URL, description: OPENAPI_SERVER_DESCRIPTION },
    ]);
  });

  it('keeps the committed apps/api/openapi.json clean for chain-mcp consumption', () => {
    const artifactPath = fileURLToPath(
      new URL('../../openapi.json', import.meta.url),
    );
    const spec = JSON.parse(readFileSync(artifactPath, 'utf8')) as ExportedSpec;
    const pathKeys = Object.keys(spec.paths);

    expect(pathKeys.length).toBeGreaterThan(0);
    expect(
      pathKeys.every((pathKey) => pathKey.startsWith(OPENAPI_SCOPE_PREFIX)),
    ).toBe(true);
    expect(spec.servers).toEqual([
      { url: OPENAPI_SERVER_URL, description: OPENAPI_SERVER_DESCRIPTION },
    ]);

    const operations = Object.values(spec.paths).flatMap((pathItem) =>
      HTTP_METHODS.map((method) => pathItem[method]).filter(
        (operation): operation is ExportedOperation => Boolean(operation),
      ),
    );
    const operationIds = operations.map((operation) => operation.operationId);
    expect(
      operationIds.every((operationId) => typeof operationId === 'string'),
    ).toBe(true);
    expect(new Set(operationIds).size).toBe(operationIds.length);
    for (const operationId of operationIds) {
      expect(operationId).toMatch(/^[A-Za-z0-9_]+$/);
    }

    for (const operation of operations) {
      for (const response of Object.values(operation.responses ?? {})) {
        expect(response.description?.trim()).toBeTruthy();
      }
    }
  });
});
