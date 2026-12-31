import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { Public } from '../auth/auth.decorators.js';
import { RedisCacheService } from '../cache/redis-cache.service.js';
import { DatabaseHealthIndicator } from './database.health.js';

@Controller('health')
@Public()
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
    private readonly redisCache: RedisCacheService,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([() => this.database.isHealthy()]);
  }

  @Get('live')
  live() {
    return { status: 'ok', service: 'nexestate-api' };
  }

  @Get('cache')
  cache() {
    return this.redisCache.getHealth();
  }
}
