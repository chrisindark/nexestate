import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import { Logger } from '@nestjs/common';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

const swaggerLogger = new Logger('Swagger');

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

  return SwaggerModule.createDocument(app, documentConfig);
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
