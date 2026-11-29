import { Injectable } from '@nestjs/common';
import { HealthIndicatorService } from '@nestjs/terminus';
import { DatabaseService } from '../database/database.service.js';

@Injectable()
export class DatabaseHealthIndicator {
  constructor(
    private readonly db: DatabaseService,
    private readonly healthIndicator: HealthIndicatorService,
  ) {}

  isHealthy() {
    return this.healthIndicator
      .check('database')
      .attempt(async () => {
        await this.db.ping();
      })
      .withTimeout(3000);
  }
}
