import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import {
  CurrentUser,
  Public,
  RequireAuth,
  SkipOrgProvision,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import {
  AcceptInvitationDto,
  CreateInvitationDto,
} from './dto/create-invitation.dto.js';
import { PreviewInvitationQueryDto } from './dto/invitations-query.dto.js';
import { InvitationsService } from './invitations.service.js';

@Controller('invitations')
export class InvitationsController {
  constructor(private readonly invitationsService: InvitationsService) {}

  @Get('preview')
  @Public()
  preview(@Query() { token }: PreviewInvitationQueryDto) {
    return this.invitationsService.previewInvitation(token);
  }

  @Get('pending-for-me')
  @RequireAuth()
  @SkipOrgProvision()
  listPendingForMe(@CurrentUser() user: AuthenticatedUser) {
    return this.invitationsService.listPendingForUser(user);
  }

  @Post('accept')
  @RequireAuth()
  @SkipOrgProvision()
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: AcceptInvitationDto,
  ) {
    return this.invitationsService.acceptInvitation(user, dto);
  }

  @Get()
  listOrgInvitations(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    if (!isOrganizationOwner(user) && user?.memberRole !== 'partner') {
      throw new ForbiddenException(
        'Only owners or partners can view workspace invitations.',
      );
    }
    return this.invitationsService.listInvitations(orgId);
  }

  @Post()
  create(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateInvitationDto,
    @Req() request: { headers: Record<string, string | string[] | undefined> },
  ) {
    return this.invitationsService.createInvitation(
      orgId,
      user,
      dto,
      request.headers.origin,
    );
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  revoke(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only organization owners can revoke invitations.',
      );
    }
    return this.invitationsService.revokeInvitation(orgId, id, user?.userId);
  }
}
