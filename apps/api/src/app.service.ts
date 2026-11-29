import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class AppService {
  private readonly logger = new Logger(AppService.name);

  constructor(private readonly configService: ConfigService) {}

  getProjectName(): string {
    return this.configService.get<string>('PROJECT_NAME')?.trim() || 'nexestate';
  }

  getHealth() {
    return {
      status: 'ok',
      service: 'nexestate-api',
      version: '0.0.1',
      timestamp: new Date().toISOString(),
    };
  }
}
