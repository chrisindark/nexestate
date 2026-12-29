import './instrument.js';
import { timingSafeEqual } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyHelmet from '@fastify/helmet';
import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { collectDefaultMetrics, Registry } from 'prom-client';
import { AppModule } from './app.module.js';
import { AuditService } from './audit/audit.service.js';
import { trustProxyPeer } from './common/client-ip.js';
import { buildApiContentSecurityPolicy } from './common/content-security-policy.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import { JsonLogger } from './common/json-logger.js';
import {
  CORRELATION_ID_HEADER,
  correlationIdMiddleware,
  requestLoggingMiddleware,
  userTenantContextMiddleware,
} from './common/middlewares.js';
import { isOriginAllowed } from './common/origin.util.js';
import { registerProcessListeners } from './common/process-listeners.js';
import { setupSwagger } from './common/swagger.js';
import configuration, {
  type AppConfigService,
} from './config/configuration.js';

const factoryLogger = new Logger('AppFactory');
const metricsRegistry = new Registry();
let metricsCollected = false;

function metricsTokenMatches(
  headerValue: string | undefined,
  token: string,
): boolean {
  const presented = Buffer.from(headerValue ?? '');
  const expected = Buffer.from(`Bearer ${token}`);
  if (presented.length !== expected.length) return false;
  return timingSafeEqual(presented, expected);
}

function registerMetrics(
  app: NestFastifyApplication,
  isProduction: boolean,
): void {
  if (process.env.METRICS_ENABLED === 'false') return;
  if (!metricsCollected) {
    collectDefaultMetrics({ register: metricsRegistry });
    metricsCollected = true;
  }
  const metricsToken = process.env.METRICS_AUTH_TOKEN?.trim();
  app
    .getHttpAdapter()
    .getInstance()
    .get('/metrics', async (req, reply) => {
      if (metricsToken) {
        if (!metricsTokenMatches(req.headers.authorization, metricsToken)) {
          return reply.code(401).send({ error: 'Unauthorized' });
        }
      } else if (isProduction && process.env.METRICS_PUBLIC !== 'true') {
        return reply.code(404).send({ error: 'Metrics endpoint disabled' });
      }
      reply.header('content-type', metricsRegistry.contentType);
      return reply.send(await metricsRegistry.metrics());
    });
}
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
    // Trust X-Forwarded-For only from a local/private reverse proxy; a direct
    // public client must not be able to choose its own rate-limit bucket.
    trustProxy: trustProxyPeer,
  });

  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    adapter,
    { rawBody: true, bufferLogs: true },
  );
  app.useLogger(new JsonLogger({ service: 'nexestate-api' }));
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

  const swaggerConfig = config.get('swagger', { infer: true });

  await app.register(fastifyHelmet, {
    // API may be called cross-origin when NEXT_PUBLIC_API_PROXY=false.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      useDefaults: false,
      directives: buildApiContentSecurityPolicy(swaggerConfig.enabled),
    },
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
    // Lazy app.get: filter is constructed manually, AuditService resolves
    // from the container at request time for post-rollback quota audits.
    new HttpExceptionFilter(httpAdapterHost, (input) =>
      app.get(AuditService).record(input),
    ),
  );

  if (swaggerConfig.enabled) {
    setupSwagger(app, swaggerConfig.path);
  }

  registerMetrics(app, isProduction);

  return app;
}
