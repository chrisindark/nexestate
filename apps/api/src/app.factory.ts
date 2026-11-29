import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';

function buildCorsOriginOption(rawOrigins: string) {
  const entries = rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (entries.length <= 1 && !entries[0]?.includes('*')) {
    return entries[0] ?? 'http://localhost:3000';
  }

  return (
    origin: string | undefined,
    callback: (err: Error | null, allow?: boolean) => void,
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
  app.useBodyParser('json', { limit: '10mb' });

  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  const rawCorsOrigin =
    process.env.CORS_ORIGINS ?? process.env.CORS_ORIGIN ?? 'http://localhost:3000';

  app.enableCors({
    origin: buildCorsOriginOption(rawCorsOrigin),
    credentials: process.env.CORS_ALLOW_CREDENTIALS !== 'false',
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
