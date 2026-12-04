import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
} from '@nestjs/common';
import {
  CurrentUser,
  RequireAuth,
  SkipTwoFactor,
} from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  ConfirmTwoFactorDto,
  DisableTwoFactorDto,
  VerifyTwoFactorDto,
} from './dto/two-factor.dto.js';
import {
  TWO_FACTOR_GRANT_HEADER,
  type TwoFactorState,
} from './two-factor.constants.js';
import { TwoFactorService } from './two-factor.service.js';

interface RequestWithHeaders {
  headers: Record<string, string | string[] | undefined>;
}

@Controller('auth/totp')
@RequireAuth()
@SkipTwoFactor()
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  private async isVerified(
    user: AuthenticatedUser,
    request: RequestWithHeaders,
  ): Promise<boolean> {
    const raw = request.headers[TWO_FACTOR_GRANT_HEADER];
    const token = Array.isArray(raw) ? raw[0] : raw;
    return token ? this.twoFactor.isGrantValid(token, user.userId) : false;
  }

  @Get('status')
  async status(
    @CurrentUser() user: AuthenticatedUser,
    @Req() request: RequestWithHeaders,
  ): Promise<TwoFactorState> {
    return this.twoFactor.getState(
      user.userId,
      await this.isVerified(user, request),
    );
  }

  @Post('setup')
  setup(@CurrentUser() user: AuthenticatedUser) {
    return this.twoFactor.startSetup(user);
  }

  @Post('confirm')
  confirm(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ConfirmTwoFactorDto,
  ) {
    return this.twoFactor.confirmSetup(user, dto.code);
  }

  @Post('verify')
  async verify(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: VerifyTwoFactorDto,
  ) {
    if (!dto.code && !dto.recoveryCode) {
      throw new BadRequestException(
        'Provide the authenticator code or a recovery code.',
      );
    }
    return this.twoFactor.verifyChallenge(
      user,
      dto.code ?? '',
      dto.recoveryCode,
    );
  }

  @Post('skip')
  skip(@CurrentUser() user: AuthenticatedUser) {
    return this.twoFactor.skipSetup(user);
  }

  @Post('disable')
  disable(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DisableTwoFactorDto,
  ) {
    return this.twoFactor.disable(user, dto.code);
  }
}
