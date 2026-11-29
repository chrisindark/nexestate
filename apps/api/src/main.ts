import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createConfiguredApp } from './app.factory.js';
import type { AppConfigService } from './config/configuration.js';

const logger = new Logger('Bootstrap');

async function bootstrap(): Promise<void> {
  const app = await createConfiguredApp();
  const config = app.get(ConfigService) as AppConfigService;
  const port = config.get('app.port', { infer: true });
  await app.listen(port, '0.0.0.0');
  logger.log(`Nexestate API listening on http://0.0.0.0:${port}/api/v1`);
}

await bootstrap();
