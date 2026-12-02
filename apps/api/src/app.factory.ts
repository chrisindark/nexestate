import crypto from 'node:crypto';
import {
  INestApplication,
  Logger,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { AppConfigService } from './config/configuration.js';

const factoryLogger = new Logger('AppFactory');
const SAFE_CORRELATION_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
const VERCEL_PREVIEW_PATTERN_RE = /^https:\/\/([a-z0-9-]+-)?\*\.vercel\.app$/i;

export function isOriginAllowed(origin: string, entries: string[]): boolean {
  return entries.some((entry) => {
    if (entry === '*') return true;
    if (entry === origin) return true;
    const vercelMatch = VERCEL_PREVIEW_PATTERN_RE.exec(entry);
    if (vercelMatch) {
      const prefix = vercelMatch[1] ?? '';
      const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(
        `^https://${escapedPrefix}[a-z0-9-]+\\.vercel\\.app$`,
        'i',
      ).test(origin);
    }
    return false;
  });
}

export function buildCorsOriginOption(entries: string[]) {
  if (entries.length <= 1 && !entries[0]?.includes('*')) {
    return entries[0] ?? 'http://localhost:3000';
  }

  return (
    origin: string | undefined,
    callback: (error: Error | null, allow?: boolean) => void,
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

function correlationIdMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const rawIncoming =
    req.headers['x-correlation-id'] ?? req.headers['x-request-id'];
  const candidate = Array.isArray(rawIncoming) ? rawIncoming[0] : rawIncoming;
  const correlationId =
    typeof candidate === 'string' &&
    SAFE_CORRELATION_ID_RE.test(candidate.trim())
      ? candidate.trim()
      : crypto.randomUUID();
  res.setHeader('X-Correlation-ID', correlationId);
  next();
}

export async function createConfiguredApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Cast is safe: AppConfigModule registers a ConfigService with normalized config.
  const config = app.get(ConfigService) as AppConfigService;
  const isProduction = config.get('app.isProduction', { infer: true });
  const isVercel = config.get('app.isVercel', { infer: true });

  app.disable('x-powered-by');
  if (isProduction || isVercel) {
    app.set('trust proxy', 1);
  }

  app.use(correlationIdMiddleware);
  app.use(
    helmet({
      // API may be called cross-origin when NEXT_PUBLIC_API_PROXY=false.
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: false,
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );

  app.useBodyParser('json', {
    limit: config.get('app.bodyLimit', { infer: true }),
  });

  app.setGlobalPrefix(config.get('app.apiPrefix', { infer: true }));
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
    exposedHeaders: ['X-Correlation-ID'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  return app;
}
