import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { IdParamDto } from '../common/dto/params.dto.js';
import { ExportsService } from './exports.service.js';

@Controller('organizations/current/export')
@RequireAuth()
export class ExportsController {
  constructor(private readonly exportsService: ExportsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  requestExport(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.exportsService.requestExport(user);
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
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.exportsService.getExport(user, id);
  }
}
