import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
} from '@nestjs/common';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import { CurrentUser } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { UpdateMemberDto } from './dto/update-member.dto.js';
import { MembersService } from './members.service.js';

@Controller('members')
export class MembersController {
  constructor(private readonly membersService: MembersService) {}

  @Get()
  listMembers(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can view the team directory.',
      );
    }
    return this.membersService.listMembers(orgId);
  }

  @Put(':id')
  updateMember(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: UpdateMemberDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can update team roles and scopes.',
      );
    }
    return this.membersService.updateMember(orgId, id, dto, user?.userId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMember(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can remove team members.',
      );
    }
    return this.membersService.removeMember(orgId, id, user?.userId);
  }
}
