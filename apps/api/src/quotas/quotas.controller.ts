import { Controller, Get } from '@nestjs/common';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { QuotasService } from './quotas.service.js';

@Controller('organizations')
export class QuotasController {
  constructor(private readonly quotasService: QuotasService) {}

  /** Plan + current usage for the caller's workspace (settings meters). */
  @Get('current/usage')
  async getCurrentUsage(@CurrentOrg() orgId: string) {
    return this.quotasService.getUsage(orgId);
  }
}
