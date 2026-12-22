import {
  Controller,
  ForbiddenException,
  Get,
  Query,
  StreamableFile,
} from '@nestjs/common';
import {
  hasScopeAccess,
  isOrganizationOwner,
} from '../auth/access-control.util.js';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { AccountingService } from './accounting.service.js';
import {
  AccountingPackExportQueryDto,
  AccountingQueryDto,
  AccountingStreamExportQueryDto,
  Gstr1ExportQueryDto,
} from './dto/accounting-query.dto.js';

@Controller('accounting')
@RequireAuth()
export class AccountingController {
  constructor(private readonly accountingService: AccountingService) {}

  private assertCanAccessAccounting(
    user: AuthenticatedUser | undefined,
    businessId?: string,
  ): void {
    if (isOrganizationOwner(user)) return;

    if (businessId && hasScopeAccess(user, 'pos', 'manage', { businessId })) {
      return;
    }

    if (hasScopeAccess(user, 'finance', 'read')) {
      return;
    }

    throw new ForbiddenException(
      'Only workspace owners or members with finance/accountant access can view tax summaries and export accounting packs.',
    );
  }

  @Get('tax-summary')
  getTaxSummary(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: AccountingQueryDto,
  ) {
    this.assertCanAccessAccounting(user, query.businessId);
    return this.accountingService.getTaxSummary(orgId, query);
  }

  @Get('export/gstr1.json')
  exportGstr1Json(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: Gstr1ExportQueryDto,
  ) {
    this.assertCanAccessAccounting(user, query.businessId);
    return this.accountingService.buildGstr1Summary(orgId, query);
  }

  @Get('export/accountant-pack')
  async exportAccountantPack(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: AccountingPackExportQueryDto,
  ): Promise<StreamableFile> {
    this.assertCanAccessAccounting(user, query.businessId);
    const { filename, contentType, buffer } =
      await this.accountingService.exportAccountantPack(orgId, query, user);

    return new StreamableFile(buffer, {
      type: contentType,
      disposition: `attachment; filename="${filename}"`,
    });
  }

  @Get('export/stream')
  streamAccountingExport(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: AccountingStreamExportQueryDto,
  ): StreamableFile {
    this.assertCanAccessAccounting(user, query.businessId);
    const { filename, contentType, stream } =
      this.accountingService.streamAccountingExport(orgId, query, user);

    return new StreamableFile(stream, {
      type: contentType,
      disposition: `attachment; filename="${filename}"`,
    });
  }
}
