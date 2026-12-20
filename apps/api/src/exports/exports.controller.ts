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
  UnauthorizedException,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { GetExportQueryDto, RequestExportDto } from './dto/export.dto.js';
import { ExportsService } from './exports.service.js';

@Controller('organizations/current/export')
@RequireAuth()
export class ExportsController {
  constructor(private readonly exportsService: ExportsService) {}

  @Post()
  async requestExport(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: RequestExportDto | undefined,
    @Res({ passthrough: true }) res: { status: (code: number) => unknown },
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    const record = await this.exportsService.requestExport(user, dto);
    if (record.status === 'pending' || record.status === 'running') {
      res.status(HttpStatus.ACCEPTED);
    } else {
      res.status(HttpStatus.OK);
    }
    return record;
  }

  @Post(':id/process')
  @HttpCode(HttpStatus.OK)
  processExport(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.exportsService.triggerExportProcessing(user, id);
  }

  @Get()
  listExports(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.exportsService.listExports(user);
  }

  @Get(':id')
  getExport(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Param() { id }: IdParamDto,
    @Query() query: GetExportQueryDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.exportsService.getExport(user, id, {
      markDownloaded: Boolean(query.download),
    });
  }
}
