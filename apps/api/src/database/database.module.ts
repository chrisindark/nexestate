import { Global, Module } from '@nestjs/common';
import { CacheModule } from '../cache/cache.module.js';
import { AppConfigModule } from '../config/config.module.js';
import { DatabaseService } from './database.service.js';

@Global()
@Module({
  imports: [AppConfigModule, CacheModule],
  providers: [DatabaseService],
  exports: [DatabaseService],
})
export class DatabaseModule {}
