import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/auth.decorators.js';
import { AppService } from './app.service.js';

@Controller()
@Public()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  getProjectName(): string {
    return this.appService.getProjectName();
  }

  @Get('health')
  getHealth() {
    return this.appService.getHealth();
  }
}
