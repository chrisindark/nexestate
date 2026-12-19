import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  isModuleEnabledForUser,
  isOrganizationOwner,
} from '../auth/access-control.util.js';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import {
  ListNotificationLogsQueryDto,
  SendNotificationDto,
  UpdateNotificationSettingsDto,
} from './dto/notifications.dto.js';
import {
  moduleForTrigger,
  NotificationsService,
} from './notifications.service.js';

@Controller('notifications')
@RequireAuth()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  private assertOwner(user: AuthenticatedUser | undefined): void {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only workspace owners can manage notification settings and history.',
      );
    }
  }

  @Get('settings')
  getSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    this.assertOwner(user);
    return this.notificationsService.getSettings(orgId);
  }

  @Patch('settings')
  updateSettings(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateNotificationSettingsDto,
  ) {
    this.assertOwner(user);
    return this.notificationsService.updateSettings(orgId, dto, user);
  }

  @Get('logs')
  listLogs(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: ListNotificationLogsQueryDto,
  ) {
    this.assertOwner(user);
    return this.notificationsService.listLogs(orgId, query);
  }

  @Post('send')
  @HttpCode(HttpStatus.OK)
  send(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: SendNotificationDto,
  ) {
    const requiredModule = moduleForTrigger(dto.triggerType);
    if (
      user &&
      !isOrganizationOwner(user) &&
      !isModuleEnabledForUser(user, requiredModule)
    ) {
      throw new ForbiddenException(
        `Module '${requiredModule}' is not enabled for this workspace.`,
      );
    }
    return this.notificationsService.sendManualNotification(orgId, dto, user);
  }
}
