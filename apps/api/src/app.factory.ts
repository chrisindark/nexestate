import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { AppConfigService } from './config/configuration.js';

function buildCorsOriginOption(entries: string[]) {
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

    const allowed = entries.some((entry) => {
      if (entry === origin) return true;
      if (entry === 'https://*.vercel.app') {
        return /^https:\/\/[a-z0-9-]+\.vercel\.app$/i.test(origin);
      }
      return false;
    });

    callback(null, allowed);
  };
}

export async function createConfiguredApp(): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Cast is safe: AppConfigModule registers a ConfigService with normalized config.
  const config = app.get(ConfigService) as AppConfigService;

  app.useBodyParser('json', { limit: config.get('app.bodyLimit', { infer: true }) });

  app.setGlobalPrefix(config.get('app.apiPrefix', { infer: true }));
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });

  app.enableCors({
    origin: buildCorsOriginOption(config.get('cors.origins', { infer: true })),
    credentials: config.get('cors.credentials', { infer: true }),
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
