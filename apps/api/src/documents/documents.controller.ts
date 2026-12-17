import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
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
  ConfirmDocumentUploadDto,
  CreateUploadIntentDto,
  ListDocumentsQueryDto,
} from './dto/documents.dto.js';
import { DocumentsService } from './documents.service.js';

@Controller('documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Get()
  @RequireAuth()
  listDocuments(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: ListDocumentsQueryDto,
  ) {
    if (!user) throw new UnauthorizedException('Authentication required.');
    return this.documents.listDocuments(user, query);
  }

  @Post('upload-url')
  @RequireAuth()
  createUploadIntent(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: CreateUploadIntentDto,
  ) {
    if (!user) throw new UnauthorizedException('Authentication required.');
    return this.documents.createUploadIntent(user, dto);
  }

  @Post(':id/confirm')
  @RequireAuth()
  confirmUpload(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Body() dto: ConfirmDocumentUploadDto,
  ) {
    if (!user) throw new UnauthorizedException('Authentication required.');
    return this.documents.confirmUpload(user, id, dto);
  }

  @Get(':id/download-url')
  @RequireAuth()
  getDownloadUrl(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!user) throw new UnauthorizedException('Authentication required.');
    return this.documents.getDownloadUrl(user, id);
  }

  @Delete(':id')
  @RequireAuth()
  deleteDocument(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!user) throw new UnauthorizedException('Authentication required.');
    return this.documents.deleteDocument(user, id);
  }

  @Get('admin/support/:id')
  @RequireAuth()
  @UseGuards(PlatformAdminGuard)
  listSupportScreenshotsForAdmin(@Param() { id }: IdParamDto) {
    return this.documents.listSupportScreenshotsForAdmin(id);
  }
}
