import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import {
  CORRELATION_ID_HEADER,
  correlationIdMiddleware,
  requestLoggingMiddleware,
  userTenantContextMiddleware,
} from './common/middlewares.js';
import { isOriginAllowed } from './common/origin.util.js';
import { registerProcessListeners } from './common/process-listeners.js';
import configuration, {
  type AppConfigService,
} from './config/configuration.js';

const factoryLogger = new Logger('AppFactory');
const DEFAULT_BODY_LIMIT_BYTES = 10 * 1024 * 1024;

export { isOriginAllowed };

export function parseBodyLimitBytes(rawLimit: string): number {
  const trimmed = rawLimit.trim().toLowerCase();
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb)?$/.exec(trimmed);
  if (!match) {
    return DEFAULT_BODY_LIMIT_BYTES;
  }
  const value = Number.parseFloat(match[1]);
  if (!Number.isFinite(value) || value <= 0) {
    return DEFAULT_BODY_LIMIT_BYTES;
  }
  const unit = match[2] ?? 'b';
  const multipliers: Record<string, number> = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024,
    gb: 1024 * 1024 * 1024,
  };
  return Math.floor(value * (multipliers[unit] ?? 1));
}

export function buildCorsOriginOption(entries: string[]) {
  if (entries.length <= 1 && !entries[0]?.includes('*')) {
    return entries[0] ?? 'http://localhost:3000';
  }

  return (
    origin: string | undefined,
    callback: (error: Error | null, allow: boolean) => void,
  ) => {
    if (!origin) {
      callback(null, true);
      return;
    }

    callback(null, isOriginAllowed(origin, entries));
  };
}

export function resolveCorsCredentials(
  entries: string[],
  requestedCredentials: boolean,
): boolean {
  if (entries.includes('*') && requestedCredentials) {
    factoryLogger.warn(
      'CORS_ORIGINS includes "*"; disabling CORS_ALLOW_CREDENTIALS to comply with browser security.',
    );
    return false;
  }
  return requestedCredentials;
}

export async function createConfiguredApp(): Promise<NestFastifyApplication> {
  const bootstrapConfig = configuration();
  const adapter = new FastifyAdapter({
    bodyLimit: parseBodyLimitBytes(bootstrapConfig.app.bodyLimit),
    trustProxy:
      bootstrapConfig.app.isProduction || bootstrapConfig.app.isVercel,
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    adapter,
  );
  // Cast is safe: AppConfigModule registers a ConfigService with normalized config.
  const config = app.get(ConfigService) as AppConfigService;
  const isProduction = config.get('app.isProduction', { infer: true });
  const isTest = config.get('app.isTest', { infer: true });
  const isVercel = config.get('app.isVercel', { infer: true });
  const apiPrefix = config.get('app.apiPrefix', { infer: true });

  app.enableShutdownHooks();
  registerProcessListeners(app, {
    exitOnUncaught: !isTest && !isVercel,
  });

  app.use(correlationIdMiddleware);
  app.use(userTenantContextMiddleware);
  app.use(requestLoggingMiddleware);

  await app.register(fastifyCookie, {
    secret: config.get('app.cookieSecret', { infer: true }),
  });

  await app.register(fastifyHelmet, {
    // API may be called cross-origin when NEXT_PUBLIC_API_PROXY=false.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
    referrerPolicy: { policy: 'no-referrer' },
  });

  app.setGlobalPrefix(apiPrefix);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  const corsOrigins = config.get('cors.origins', { infer: true });
  if (
    isProduction &&
    (corsOrigins.includes('*') || corsOrigins.includes('https://*.vercel.app'))
  ) {
    factoryLogger.warn(
      'CORS_ORIGINS uses a broad wildcard ("*" or "https://*.vercel.app") in production; prefer exact origins or "https://<project>-*.vercel.app".',
    );
  }

  app.enableCors({
    origin: buildCorsOriginOption(corsOrigins),
    credentials: resolveCorsCredentials(
      corsOrigins,
      config.get('cors.credentials', { infer: true }),
    ),
    exposedHeaders: [CORRELATION_ID_HEADER],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const httpAdapterHost = app.get(HttpAdapterHost);
  app.useGlobalFilters(
    new AllExceptionsFilter(httpAdapterHost, isProduction),
    new HttpExceptionFilter(httpAdapterHost),
  );

  const swaggerConfig = config.get('swagger', { infer: true });
  if (swaggerConfig.enabled) {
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
    const document = SwaggerModule.createDocument(app, documentConfig);
    SwaggerModule.setup(swaggerConfig.path, app, document, {
      useGlobalPrefix: true,
      swaggerOptions: {
        persistAuthorization: true,
      },
    });
  }

  return app;
}
