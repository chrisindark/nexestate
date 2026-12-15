import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  StreamableFile,
  UnauthorizedException,
} from '@nestjs/common';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  ImportEntityParamDto,
  ImportTemplateQueryDto,
  RunBulkImportDto,
} from './dto/imports.dto.js';
import { ImportsService } from './imports.service.js';

@Controller('imports')
@RequireAuth()
export class ImportsController {
  constructor(private readonly importsService: ImportsService) {}

  @Get('templates')
  listTemplates(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.importsService.listTemplates(user);
  }

  @Get('templates/:entityType')
  downloadTemplate(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { entityType }: ImportEntityParamDto,
    @Query() query: ImportTemplateQueryDto,
    @Res({ passthrough: true })
    reply: { header(name: string, value: string): unknown },
  ): StreamableFile {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    const format = query.format ?? 'csv';
    const file = this.importsService.downloadTemplate(user, entityType, format);
    reply.header('Content-Type', file.contentType);
    reply.header(
      'Content-Disposition',
      `attachment; filename="${file.filename}"`,
    );
    return new StreamableFile(file.data);
  }

  @Post('execute')
  @HttpCode(HttpStatus.OK)
  executeImport(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: RunBulkImportDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.importsService.executeImport(orgId, user, dto);
  }
}
