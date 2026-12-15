import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { PlatformAdminGuard } from '../platform-access/platform-admin.guard.js';
import {
  CreateSupportTicketDto,
  ListSupportTicketsQueryDto,
  UpdateSupportTicketStatusDto,
} from './dto/support.dto.js';
import { SupportService } from './support.service.js';

@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post()
  @RequireAuth()
  create(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateSupportTicketDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.support.create(user, dto);
  }

  @Get()
  @RequireAuth()
  list(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.support.listForOrganization(user.organizationId);
  }

  @Get('admin')
  @RequireAuth()
  @UseGuards(PlatformAdminGuard)
  listAdmin(@Query() query: ListSupportTicketsQueryDto) {
    return this.support.listAllForAdmin(query.status);
  }

  @Patch(':id/status')
  @RequireAuth()
  @UseGuards(PlatformAdminGuard)
  updateStatus(
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateSupportTicketStatusDto,
    @CurrentUser() admin?: AuthenticatedUser,
  ) {
    return this.support.updateStatus(id, dto.status, admin);
  }
}
