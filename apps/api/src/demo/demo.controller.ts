import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { DemoService } from './demo.service.js';
import { SeedDemoDto } from './dto/demo.dto.js';

@Controller('organizations/current/demo')
@RequireAuth()
export class DemoController {
  constructor(private readonly demo: DemoService) {}

  @Get()
  getStatus(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.demo.getStatus(user);
  }

  @Post('seed')
  @HttpCode(HttpStatus.OK)
  seed(
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: SeedDemoDto,
  ) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.demo.seed(user, dto?.mode);
  }

  @Post('reset')
  @HttpCode(HttpStatus.OK)
  reset(@CurrentUser() user: AuthenticatedUser | undefined) {
    if (!user) {
      throw new UnauthorizedException('Authentication required.');
    }
    return this.demo.reset(user);
  }
}
