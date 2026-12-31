import { describe, expect, it, vi } from 'vitest';
import type { HealthCheckService } from '@nestjs/terminus';
import type { RedisCacheService } from '../cache/redis-cache.service.js';
import type { DatabaseHealthIndicator } from './database.health.js';
import { HealthController } from './health.controller.js';

describe('HealthController', () => {
  it('live() returns ok without querying the database or cache', () => {
    const check = vi.fn();
    const isHealthy = vi.fn();
    const getHealth = vi.fn();

    const controller = new HealthController(
      { check } as unknown as HealthCheckService,
      { isHealthy } as unknown as DatabaseHealthIndicator,
      { getHealth } as unknown as RedisCacheService,
    );

    expect(controller.live()).toEqual({
      status: 'ok',
      service: 'nexestate-api',
    });
    expect(check).not.toHaveBeenCalled();
    expect(isHealthy).not.toHaveBeenCalled();
    expect(getHealth).not.toHaveBeenCalled();
  });
});
