import {
  BadRequestException,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  InternalServerErrorException,
  Req,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  buildCorsOriginOption,
  createConfiguredApp,
  isOriginAllowed,
  parseBodyLimitBytes,
  resolveCorsCredentials,
} from './app.factory.js';
import { trustProxyPeer } from './common/client-ip.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { HttpExceptionFilter } from './common/filters/http-exception.filter.js';
import {
  CORRELATION_ID_HEADER,
  correlationIdMiddleware,
  requestLoggingMiddleware,
  userTenantContextMiddleware,
} from './common/middlewares.js';
import { getCorrelationId } from './common/request-context.js';
import {
  OPENAPI_SCOPE_PREFIX,
  OPENAPI_SERVER_DESCRIPTION,
  OPENAPI_SERVER_URL,
  resolveSwaggerUiAvailability,
} from './common/swagger.js';

@Controller('probe')
class ProbeController {
  @Get('ok')
  ok() {
    return { ok: true, correlationId: getCorrelationId() ?? null };
  }

  @Get('http-error')
  httpError() {
    throw new BadRequestException('Invalid probe payload');
  }

  @Get('server-http-error')
  serverHttpError() {
    throw new InternalServerErrorException('Database timeout');
  }

  @Get('unhandled')
  unhandled() {
    throw new Error('Unexpected boom');
  }

  @Get('ip')
  ip(@Req() req: { ip?: string }) {
    return { ip: req.ip ?? null };
  }
}

describe('app.factory security & Fastify bootstrap', () => {
  it('matches exact origins and scoped Vercel preview origins without matching unrelated apps', () => {
    const allowed = [
      'https://nexestate.example.com',
      'https://nexestate-*.vercel.app',
    ];

    expect(isOriginAllowed('https://nexestate.example.com', allowed)).toBe(
      true,
    );
    expect(
      isOriginAllowed(
        'https://nexestate-git-staging-chrisindark.vercel.app',
        allowed,
      ),
    ).toBe(true);
    expect(isOriginAllowed('https://evil-app.vercel.app', allowed)).toBe(false);
    expect(
      isOriginAllowed('https://nexestate.vercel.app.attacker.com', allowed),
    ).toBe(false);
  });

  it('disables credentials when wildcard * is in CORS_ORIGINS', () => {
    expect(resolveCorsCredentials(['*'], true)).toBe(false);
    expect(resolveCorsCredentials(['http://localhost:3000'], true)).toBe(true);
    expect(resolveCorsCredentials(['http://localhost:3000'], false)).toBe(
      false,
    );
  });

  it('parses body limit strings into bytes', () => {
    expect(parseBodyLimitBytes('10mb')).toBe(10 * 1024 * 1024);
    expect(parseBodyLimitBytes('512kb')).toBe(512 * 1024);
    expect(parseBodyLimitBytes('2048')).toBe(2048);
    expect(parseBodyLimitBytes('invalid')).toBe(10 * 1024 * 1024);
    expect(typeof buildCorsOriginOption(['http://localhost:3000'])).toBe(
      'string',
    );
  });

  describe('Fastify middlewares and global exception filters', () => {
    let app: NestFastifyApplication;

    beforeAll(async () => {
      const moduleRef = await Test.createTestingModule({
        controllers: [ProbeController],
      }).compile();

      app = moduleRef.createNestApplication<NestFastifyApplication>(
        new FastifyAdapter({ trustProxy: trustProxyPeer }),
      );
      app.use(correlationIdMiddleware);
      app.use(userTenantContextMiddleware);
      app.use(requestLoggingMiddleware);

      const httpAdapterHost = app.get(HttpAdapterHost);
      app.useGlobalFilters(
        new AllExceptionsFilter(httpAdapterHost, true),
        new HttpExceptionFilter(httpAdapterHost),
      );

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await app.close();
    });

    it('propagates correlation ID into AsyncLocalStorage and response headers', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/probe/ok',
        headers: { 'x-correlation-id': 'cid-probe-123' },
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['x-correlation-id']).toBe('cid-probe-123');
      expect(res.json()).toEqual({
        ok: true,
        correlationId: 'cid-probe-123',
      });
    });

    it('uses a forwarded IP only from a loopback/private proxy peer', async () => {
      const direct = await app.inject({
        method: 'GET',
        url: '/probe/ip',
        headers: { 'x-forwarded-for': '198.51.100.7' },
        remoteAddress: '203.0.113.9',
      });
      expect(direct.json()).toEqual({ ip: '203.0.113.9' });

      const proxied = await app.inject({
        method: 'GET',
        url: '/probe/ip',
        headers: { 'x-forwarded-for': '198.51.100.7' },
        remoteAddress: '127.0.0.1',
      });
      expect(proxied.json()).toEqual({ ip: '198.51.100.7' });
    });

    it('handles HttpException via HttpExceptionFilter with correlationId', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/probe/http-error',
        headers: { 'x-correlation-id': 'cid-http-400' },
      });

      expect(res.statusCode).toBe(HttpStatus.BAD_REQUEST);
      expect(res.json()).toMatchObject({
        statusCode: 400,
        message: 'Invalid probe payload',
        path: '/probe/http-error',
        correlationId: 'cid-http-400',
      });
    });

    it('masks unhandled non-HTTP exceptions in production mode via AllExceptionsFilter', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/probe/unhandled',
        headers: { 'x-correlation-id': 'cid-err-500' },
      });

      expect(res.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(res.json()).toMatchObject({
        statusCode: 500,
        error: 'Internal Server Error',
        message: 'Internal server error',
        path: '/probe/unhandled',
        correlationId: 'cid-err-500',
      });
    });

    it('redacts tokens from exception response paths', async () => {
      const tokenRes = await app.inject({
        method: 'GET',
        url: '/probe/http-error?token=secret123&page=1',
      });
      expect(tokenRes.statusCode).toBe(HttpStatus.BAD_REQUEST);
      expect(tokenRes.json()).toMatchObject({
        path: '/probe/http-error?token=%5BREDACTED%5D&page=1',
      });

      const nestedRes = await app.inject({
        method: 'GET',
        url: '/probe/unhandled?next=%2Finvite%3Ftoken%3Dsecret123',
      });
      expect(nestedRes.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(nestedRes.json()).toMatchObject({
        path: '/probe/unhandled?next=%2Finvite%3Ftoken%3D%255BREDACTED%255D',
      });
    });
  });

  describe('createConfiguredApp Fastify + Swagger + Helmet + Cookie integration', () => {
    let app: NestFastifyApplication;
    const prevSwagger = process.env.SWAGGER_ENABLED;

    beforeAll(async () => {
      process.env.SWAGGER_ENABLED = 'true';
      app = await createConfiguredApp();
      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    afterAll(async () => {
      await app.close();
      if (prevSwagger === undefined) delete process.env.SWAGGER_ENABLED;
      else process.env.SWAGGER_ENABLED = prevSwagger;
    });

    it('serves API root with helmet and correlation headers, registers cookies, and exposes Swagger OpenAPI JSON', async () => {
      const rootRes = await app.inject({
        method: 'GET',
        url: '/api/v1',
      });
      expect(rootRes.statusCode).toBe(200);
      expect(rootRes.body).toBe('nexestate');
      expect(rootRes.headers[CORRELATION_ID_HEADER.toLowerCase()]).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(rootRes.headers['x-content-type-options']).toBe('nosniff');
      expect(rootRes.headers['referrer-policy']).toBe('no-referrer');
      expect(rootRes.headers['content-security-policy']).toContain(
        "default-src 'self'",
      );
      expect(rootRes.headers['content-security-policy']).toContain(
        "frame-ancestors 'none'",
      );

      const fastify = app.getHttpAdapter().getInstance() as {
        hasPlugin?: (name: string) => boolean;
        parseCookie?: unknown;
      };
      expect(typeof fastify.parseCookie).toBe('function');

      const swaggerUi = resolveSwaggerUiAvailability();
      expect(swaggerUi.available).toBe(true);

      const docsUiRes = await app.inject({
        method: 'GET',
        url: '/api/docs',
      });
      expect(docsUiRes.statusCode).toBe(200);
      expect(docsUiRes.headers['content-type']).toContain('text/html');
      expect(docsUiRes.headers['content-security-policy']).toContain(
        "script-src 'self' 'unsafe-inline'",
      );

      const swaggerRes = await app.inject({
        method: 'GET',
        url: '/api/docs-json',
      });
      expect(swaggerRes.statusCode).toBe(200);
      const spec = swaggerRes.json() as {
        openapi: string;
        info: { title: string };
        servers?: { url: string; description?: string }[];
        paths: Record<
          string,
          Record<
            string,
            {
              operationId?: string;
              responses?: Record<string, { description?: string }>;
            }
          >
        >;
      };
      expect(spec.info.title).toBe('Nexestate API');
      expect(spec.servers).toEqual([
        { url: OPENAPI_SERVER_URL, description: OPENAPI_SERVER_DESCRIPTION },
      ]);
      const paths = Object.keys(spec.paths);
      expect(paths.length).toBeGreaterThan(0);
      expect(paths.every((path) => path.startsWith(OPENAPI_SCOPE_PREFIX))).toBe(
        true,
      );
      const operations = Object.values(spec.paths).flatMap((pathItem) =>
        Object.entries(pathItem)
          .filter(([method]) =>
            [
              'get',
              'put',
              'post',
              'delete',
              'options',
              'head',
              'patch',
              'trace',
            ].includes(method),
          )
          .map(([, operation]) => operation),
      );
      const operationIds = operations.map((operation) => operation.operationId);
      expect(
        operationIds.every((operationId) => typeof operationId === 'string'),
      ).toBe(true);
      expect(new Set(operationIds).size).toBe(operationIds.length);
      for (const operation of operations) {
        for (const response of Object.values(operation.responses ?? {})) {
          expect(response.description?.trim()).toBeTruthy();
        }
      }
      expect(HttpException).toBeDefined();
    });
  });
});
