import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Patch,
  Query,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { isOrganizationOwner } from '../auth/access-control.util.js';
import { CurrentUser, RequireAuth } from '../auth/auth.decorators.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import { getTodayKolkata } from '../common/date.util.js';
import { CurrentOrg } from '../common/decorators/current-org.decorator.js';
import { AuditService } from './audit.service.js';
import {
  ListAuditLogsQueryDto,
  UpdateAuditRetentionDto,
} from './dto/audit-logs.dto.js';

@Controller('audit-logs')
@RequireAuth()
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  private assertOwner(user: AuthenticatedUser | undefined): void {
    if (!isOrganizationOwner(user)) {
      throw new ForbiddenException(
        'Only workspace owners can access audit logs and retention settings.',
      );
    }
  }

  @Get()
  list(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: ListAuditLogsQueryDto,
  ) {
    this.assertOwner(user);
    return this.auditService.listOrgLogs(orgId, query);
  }

  @Get('retention')
  getRetention(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
  ) {
    this.assertOwner(user);
    return this.auditService.getRetentionSummary(orgId);
  }

  @Patch('retention')
  updateRetention(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Body() dto: UpdateAuditRetentionDto,
  ) {
    this.assertOwner(user);
    return this.auditService.updateOrgRetention(orgId, dto.retentionDays, user);
  }

  @Get('export')
  async exportCsv(
    @CurrentOrg() orgId: string,
    @CurrentUser() user: AuthenticatedUser | undefined,
    @Query() query: ListAuditLogsQueryDto,
    @Res({ passthrough: true })
    reply: { header(name: string, value: string): unknown },
  ): Promise<StreamableFile> {
    this.assertOwner(user);
    const { csv } = await this.auditService.exportOrgLogsCsv(
      orgId,
      query,
      user,
    );
    const stamp = getTodayKolkata();
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header(
      'Content-Disposition',
      `attachment; filename="audit-logs-${stamp}.csv"`,
    );
    reply.header('Cache-Control', 'no-store');
    return new StreamableFile(Buffer.from(csv, 'utf8'));
  }
}
