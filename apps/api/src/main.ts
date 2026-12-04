import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createConfiguredApp } from './app.factory.js';
import type { AppConfigService } from './config/configuration.js';

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  const app = await createConfiguredApp();
  const config = app.get(ConfigService) as AppConfigService;
  const port = config.get('app.port', { infer: true });
  const apiPrefix = config.get('app.apiPrefix', { infer: true });
  const swagger = config.get('swagger', { infer: true });

  await app.listen(port, '0.0.0.0');
  logger.log(
    `Nexestate API (Fastify) listening on http://0.0.0.0:${port}/${apiPrefix}/v1`,
  );
  if (swagger.enabled) {
    logger.log(
      `Swagger UI available at http://0.0.0.0:${port}/${apiPrefix}/${swagger.path}`,
    );
  }
}

await bootstrap();
