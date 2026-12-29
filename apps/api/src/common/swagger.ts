import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import {
  DocumentBuilder,
  SwaggerModule,
  type OpenAPIObject,
  type OperationObject,
  type PathItemObject,
  type ResponseObject,
} from '@nestjs/swagger';

const swaggerLogger = new Logger('Swagger');

/** Canonical production origin exported into the static OpenAPI artifact. */
export const OPENAPI_SERVER_URL = 'https://nexestate-eta.vercel.app';
export const OPENAPI_SERVER_DESCRIPTION = 'Nexestate production API';

/** Every exported operation is scoped to the versioned API prefix. */
export const OPENAPI_SCOPE_PREFIX = '/api/v1/';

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

/**
 * Stable operation IDs for MCP tool names and generated client types.
 * Matches Nest's default `<Controller>_<method>_<version>` shape used by the
 * existing coalition contract and client types, but is explicit and tested.
 */
export function deterministicOperationId(
  controllerKey: string,
  methodKey: string,
  version?: string,
): string {
  return [controllerKey, methodKey, version]
    .filter((part): part is string => Boolean(part))
    .join('_')
    .replace(/[^A-Za-z0-9_]/g, '_');
}

function defaultResponseDescription(status: string): string {
  return `HTTP ${status} response`;
}

/**
 * Normalizes the raw Nest Swagger document into the clean coalition contract:
 * only `/api/v1/*` paths, one deterministic production server, no empty
 * response descriptions (chain-mcp rejects those), and stable operation IDs.
 */
export function normalizeOpenApiDocument(
  document: OpenAPIObject,
): OpenAPIObject {
  const paths: Record<string, PathItemObject> = {};
  for (const [pathKey, pathItem] of Object.entries(document.paths ?? {})) {
    if (!pathKey.startsWith(OPENAPI_SCOPE_PREFIX)) continue;
    const normalizedPathItem: PathItemObject = { ...pathItem };
    for (const method of HTTP_METHODS) {
      const operation = normalizedPathItem[method] as
        OperationObject | undefined;
      if (!operation?.responses) continue;
      for (const [status, response] of Object.entries(operation.responses)) {
        const typedResponse = response as ResponseObject;
        if (
          typeof typedResponse.description !== 'string' ||
          typedResponse.description.trim() === ''
        ) {
          typedResponse.description = defaultResponseDescription(status);
        }
      }
    }
    paths[pathKey] = normalizedPathItem;
  }

  return {
    ...document,
    paths,
    servers: [
      {
        url: OPENAPI_SERVER_URL,
        description: OPENAPI_SERVER_DESCRIPTION,
      },
    ],
  };
}

export interface SwaggerUiAvailability {
  available: boolean;
  reason?: string;
}

/**
 * Verifies that `@fastify/static` and `swagger-ui-dist` assets are resolvable
 * from `@nestjs/swagger` before enabling Swagger UI, preventing `@nestjs/common`
 * `loadPackage` from calling `process.exit(1)` in serverless deployments.
 */
export function resolveSwaggerUiAvailability(): SwaggerUiAvailability {
  // Keep a runtime reference so TypeScript preserves the static import for
  // serverless file tracers such as `@vercel/nft`.
  if (typeof fastifyStatic !== 'function') {
    return {
      available: false,
      reason: '@fastify/static is not a plugin function.',
    };
  }

  try {
    const localRequire = createRequire(import.meta.url);
    const swaggerEntry = localRequire.resolve('@nestjs/swagger');
    const swaggerRequire = createRequire(swaggerEntry);

    swaggerRequire.resolve('@fastify/static');
    const requiredAssets = [
      swaggerRequire.resolve('swagger-ui-dist/swagger-ui-bundle.js'),
      swaggerRequire.resolve('swagger-ui-dist/swagger-ui.css'),
      swaggerRequire.resolve('swagger-ui-dist/swagger-ui-standalone-preset.js'),
      swaggerRequire.resolve('swagger-ui-dist/favicon-32x32.png'),
      swaggerRequire.resolve('swagger-ui-dist/favicon-16x16.png'),
    ];

    const missing = requiredAssets.find(
      (assetPath) => !fs.existsSync(assetPath),
    );
    if (missing) {
      return {
        available: false,
        reason: `Swagger UI static asset missing: ${path.basename(missing)}`,
      };
    }

    return { available: true };
  } catch (error) {
    return {
      available: false,
      reason: error instanceof Error ? error.message : String(error),
    };
  }
}

export function createSwaggerDocument(app: NestFastifyApplication) {
  const documentConfig = new DocumentBuilder()
    .setTitle('Nexestate API')
    .setDescription(
      'Nexestate property, workspace, hospitality, inventory, POS, and finance API.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'bearer',
    )
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'x-organization-id' },
      'organization-id',
    )
    .addApiKey(
      { type: 'apiKey', in: 'header', name: 'x-2fa-token' },
      'two-factor-grant',
    )
    .build();

  const document = SwaggerModule.createDocument(app, documentConfig, {
    operationIdFactory: deterministicOperationId,
  });
  return normalizeOpenApiDocument(document);
}

export function setupSwagger(
  app: NestFastifyApplication,
  swaggerPath: string,
): void {
  const document = createSwaggerDocument(app);
  const uiAvailability = resolveSwaggerUiAvailability();

  if (!uiAvailability.available) {
    swaggerLogger.warn(
      `Swagger UI static assets unavailable (${uiAvailability.reason}); serving OpenAPI JSON/YAML only.`,
    );
  }

  SwaggerModule.setup(swaggerPath, app, document, {
    useGlobalPrefix: true,
    ui: uiAvailability.available,
    swaggerOptions: {
      persistAuthorization: true,
    },
  });
}
