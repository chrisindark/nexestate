import { Injectable } from '@nestjs/common';
import { AppConfigService } from './config/configuration.js';

@Injectable()
export class AppService {
  constructor(private readonly config: AppConfigService) {}

  getProjectName(): string {
    return this.config.get('app.projectName', { infer: true });
  }
}
