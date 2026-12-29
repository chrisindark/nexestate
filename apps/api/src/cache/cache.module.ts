import { Global, Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module.js';
import { CacheService } from './cache.service.js';
import { RedisCacheService } from './redis-cache.service.js';

@Global()
@Module({
  imports: [AppConfigModule],
  providers: [RedisCacheService, CacheService],
  exports: [RedisCacheService, CacheService],
})
export class CacheModule {}
