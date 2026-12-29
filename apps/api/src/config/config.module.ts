import { Global, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import configuration, { AppConfigService } from './configuration.js';
import { resolveEnvFiles } from './env-files.js';
import { validateEnv } from './env.validation.js';

/**
 * Single source of truth for configuration. `load` normalizes every variable
 * with a default, so consumers only ever call ConfigService and never
 * process.env. `isGlobal` makes ConfigService injectable everywhere.
 */
@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: resolveEnvFiles(),
      load: [configuration],
      validate: validateEnv,
      cache: true,
    }),
  ],
  providers: [{ provide: AppConfigService, useExisting: ConfigService }],
  exports: [AppConfigService],
})
export class AppConfigModule {}
