import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { RequiresFlag } from '../feature-flags/feature-flag.decorator.js';
import { FeatureFlagGuard } from '../feature-flags/feature-flag.guard.js';
import {
  CreateMaintenanceTicketDto,
  ListMaintenanceTicketsQueryDto,
  MaintenanceIdParamDto,
  PostMaintenanceExpenseDto,
  UpdateMaintenanceTicketDto,
} from './dto/maintenance.dto.js';
import { MaintenanceService } from './maintenance.service.js';

@Controller('maintenance-tickets')
@UseGuards(FeatureFlagGuard)
@RequiresFlag('maintenance_tickets')
export class MaintenanceController {
  constructor(private readonly service: MaintenanceService) {}

  @Get()
  async list(
    @CurrentOrg() orgId: string,
    @Query() query: ListMaintenanceTicketsQueryDto,
  ) {
    return this.service.listTickets(orgId, query);
  }

  @Get(':id')
  async getOne(
    @CurrentOrg() orgId: string,
    @Param() params: MaintenanceIdParamDto,
  ) {
    return this.service.getById(orgId, params.id);
  }

  @Post()
  async create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateMaintenanceTicketDto,
  ) {
    return this.service.createTicket(orgId, dto, user?.userId);
  }

  @Patch(':id')
  async update(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: MaintenanceIdParamDto,
    @Body() dto: UpdateMaintenanceTicketDto,
  ) {
    return this.service.updateTicket(orgId, params.id, dto, user?.userId);
  }

  @Post(':id/post-expense')
  async postExpense(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() params: MaintenanceIdParamDto,
    @Body() dto: PostMaintenanceExpenseDto,
  ) {
    return this.service.postExpenseToFinance(
      orgId,
      params.id,
      dto,
      user?.userId,
    );
  }
}
