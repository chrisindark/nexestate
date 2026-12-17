import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { AdminOrganizationsService } from './admin-organizations.service.js';
import {
  ListAdminOrganizationsQueryDto,
  PurgeOrganizationDto,
  UpdateOrganizationQuotaDto,
} from './dto/admin-organizations.dto.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';

@Controller('admin/organizations')
@RequireAuth()
@UseGuards(PlatformAdminGuard)
export class AdminOrganizationsController {
  constructor(private readonly adminOrgs: AdminOrganizationsService) {}

  @Get()
  list(@Query() query: ListAdminOrganizationsQueryDto) {
    return this.adminOrgs.listOrganizations({
      search: query.search,
      page: query.page,
      limit: query.limit,
    });
  }

  @Patch(':id/quota')
  updateQuota(
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateOrganizationQuotaDto,
    @CurrentUser() admin?: AuthenticatedUser,
  ) {
    return this.adminOrgs.updateQuota(id, dto, admin);
  }

  @Post(':id/purge')
  @HttpCode(HttpStatus.OK)
  purgeWorkspace(
    @Param() { id }: IdParamDto,
    @Body() dto: PurgeOrganizationDto,
    @CurrentUser() admin?: AuthenticatedUser,
  ) {
    return this.adminOrgs.purgeWorkspace(id, dto, admin);
  }
}
