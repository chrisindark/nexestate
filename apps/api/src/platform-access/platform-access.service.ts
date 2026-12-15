import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { SignupGateMode } from '../config/configuration.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import { FunnelService } from '../funnel/funnel.service.js';
import { MailService } from '../mail/mail.service.js';
import { OrganizationsService } from '../organizations/organizations.service.js';
import {
  ACCOUNT_PENDING_APPROVAL,
  ACCOUNT_REVOKED,
  type AccountApprovalStatus,
} from './platform-access.constants.js';
import { PlatformAdminVerifier } from './platform-admin-verifier.service.js';

export interface ApprovalRow {
  userId: string;
  preferredOrganizationId: string | null;
  email: string | null;
  fullName: string | null;
  status: AccountApprovalStatus;
  createdAt: Date;
  updatedAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
}

const APPROVAL_COLUMNS = `
  user_id AS "userId",
  preferred_organization_id AS "preferredOrganizationId",
  email,
  full_name AS "fullName",
  status,
  created_at AS "createdAt",
  updated_at AS "updatedAt",
  decided_by AS "decidedBy",
  decided_at AS "decidedAt",
  decision_note AS "decisionNote"`;

/** Server-side signup gate. Never trust client state for these decisions. */
@Injectable()
export class PlatformAccessService {
  private readonly logger = new Logger(PlatformAccessService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly organizations: OrganizationsService,
    private readonly adminVerifier: PlatformAdminVerifier,
    private readonly mail: MailService,
    private readonly audit: AuditService,
    private readonly funnel: FunnelService,
  ) {}

  /**
   * User IDs are stable and admin-controlled, so they are trusted directly.
   * An email match is only trusted after the Admin API confirms that the
   * verified account for this subject currently owns that address.
   */
  async isPlatformAdmin(user: AuthenticatedUser | undefined): Promise<boolean> {
    if (!user) return false;
    const platform = this.config.get('platform', { infer: true });
    if (platform.adminUserIds.includes(user.userId)) return true;
    if (!user.email) return false;

    const email = user.email.trim().toLowerCase();
    const emailAllowlisted = platform.adminEmails.some(
      (entry) => entry.trim().toLowerCase() === email,
    );
    if (!emailAllowlisted) return false;

    return this.adminVerifier.isConfirmedEmail(user.userId, email);
  }

  getMode(): SignupGateMode {
    return this.config.get('platform.signupGateMode', { infer: true });
  }

  private async findApproval(
    userId: string,
    platformAdmin: boolean,
  ): Promise<ApprovalRow | undefined> {
    const res = await this.db.userContextQuery<ApprovalRow>(
      { userId, platformAdmin },
      `SELECT ${APPROVAL_COLUMNS} FROM public.account_approvals WHERE user_id = $1 LIMIT 1;`,
      [userId],
    );
    return res.rows[0];
  }

  /** Called from the auth guard on every verified request. */
  async enforce(
    user: AuthenticatedUser,
    skipProvision: boolean,
  ): Promise<void> {
    if (await this.isPlatformAdmin(user)) return;

    const approval = await this.findApproval(user.userId, false);
    if (approval?.status === 'revoked') {
      throw new ForbiddenException(ACCOUNT_REVOKED);
    }

    if (this.getMode() === 'open_with_paywall') return;
    if (skipProvision) return;
    if (approval?.status === 'approved') return;

    await this.ensurePending(user);
    throw new ForbiddenException(ACCOUNT_PENDING_APPROVAL);
  }

  private async ensurePending(user: AuthenticatedUser): Promise<void> {
    await this.db.userContextQuery(
      { userId: user.userId, email: user.email },
      `INSERT INTO public.account_approvals
         (user_id, preferred_organization_id, email, full_name, status)
       VALUES ($1, $2, $3, $4, 'pending')
       ON CONFLICT (user_id) DO NOTHING;`,
      [
        user.userId,
        user.organizationId,
        user.email ?? null,
        user.fullName ?? null,
      ],
    );
  }

  async listApprovals(status?: AccountApprovalStatus): Promise<ApprovalRow[]> {
    const res = await this.db.userContextQuery<ApprovalRow>(
      { platformAdmin: true },
      `SELECT ${APPROVAL_COLUMNS} FROM public.account_approvals
       ${status ? 'WHERE status = $1' : ''}
       ORDER BY created_at DESC;`,
      status ? [status] : [],
    );
    return res.rows;
  }

  async accept(
    userId: string,
    admin: AuthenticatedUser,
    note?: string,
  ): Promise<ApprovalRow> {
    const approval = await this.findApproval(userId, true);
    if (!approval) {
      throw new NotFoundException('Pending account request not found.');
    }

    const organizationId =
      approval.preferredOrganizationId ?? userId.slice(0, 36);
    const label = approval.fullName
      ? `${approval.fullName}'s Portfolio`
      : approval.email
        ? `${approval.email.split('@')[0]}'s Portfolio`
        : 'My Property Portfolio';

    // Provision before flipping status so a failed provision leaves the row pending.
    await this.organizations.ensureOwnerMember({
      organizationId,
      organizationName: label,
      userId,
      email: approval.email,
      fullName: approval.fullName,
    });

    const updated = await this.db.userContextTransaction<ApprovalRow>(
      { platformAdmin: true },
      async (client) => {
        const res = await client.query<ApprovalRow>(
          `UPDATE public.account_approvals
           SET status = 'approved', decided_by = $2, decided_at = CURRENT_TIMESTAMP,
               decision_note = $3, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1
           RETURNING ${APPROVAL_COLUMNS};`,
          [userId, admin.userId, note ?? null],
        );
        const row = res.rows[0];
        if (!row) {
          this.logger.error(
            `Approval row disappeared after provisioning ${userId}`,
          );
          throw new NotFoundException('Pending account request not found.');
        }
        await this.audit.record({
          category: 'admin',
          action: 'admin.account.approved',
          organizationId: row.preferredOrganizationId ?? organizationId,
          user: admin,
          platformAdmin: true,
          client,
          resourceType: 'account_approval',
          resourceId: userId,
          metadata: {
            targetEmail: row.email,
            decisionNote: note ?? null,
          },
        });
        return row;
      },
    );
    // Mail never throws (skipped/error results are logged in MailService),
    // so a mail outage cannot roll back a completed approval.
    if (updated.email) {
      await this.mail.sendTransactional({
        to: updated.email,
        subject: 'Your Nexestate account is approved',
        text: `Hi${updated.fullName ? ` ${updated.fullName}` : ''},\n\nYour Nexestate account has been approved. Sign in to Nexestate to set up your workspace and get started.\n\n— Nexestate`,
        tags: ['account-approved'],
      });
    }
    await this.funnel.recordMilestone(
      updated.preferredOrganizationId ?? organizationId,
      'signup_approved',
      {
        actorUserId: admin.userId,
        platformAdmin: true,
        metadata: { userId },
      },
    );
    return updated;
  }

  async revoke(
    userId: string,
    admin: AuthenticatedUser,
    note?: string,
  ): Promise<ApprovalRow> {
    const updated = await this.db.userContextTransaction<ApprovalRow>(
      { platformAdmin: true },
      async (client) => {
        const res = await client.query<ApprovalRow>(
          `UPDATE public.account_approvals
           SET status = 'revoked', decided_by = $2, decided_at = CURRENT_TIMESTAMP,
               decision_note = $3, updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $1
           RETURNING ${APPROVAL_COLUMNS};`,
          [userId, admin.userId, note ?? null],
        );
        const row = res.rows[0];
        if (!row) {
          throw new NotFoundException('Account request not found.');
        }
        await this.audit.record({
          category: 'admin',
          action: 'admin.account.revoked',
          organizationId: row.preferredOrganizationId,
          user: admin,
          platformAdmin: true,
          client,
          resourceType: 'account_approval',
          resourceId: userId,
          metadata: {
            targetEmail: row.email,
            decisionNote: note ?? null,
          },
        });
        return row;
      },
    );
    // Existing Supabase tokens stay valid but every API request is blocked on
    // the next check. Refresh-token revocation is intentionally out of scope.
    if (updated.email) {
      await this.mail.sendTransactional({
        to: updated.email,
        subject: 'Your Nexestate account access was revoked',
        text: `Hi${updated.fullName ? ` ${updated.fullName}` : ''},\n\nAccess to your Nexestate account has been revoked by an administrator. If you believe this is a mistake, reply to this email to reach support.\n\n— Nexestate`,
        tags: ['account-revoked'],
      });
    }
    return updated;
  }

  /** Invited staff are vouched for by the inviting org owner, not the platform admin. */
  async approveInvitedUser(user: AuthenticatedUser): Promise<void> {
    await this.db.userContextQuery(
      { platformAdmin: true },
      `INSERT INTO public.account_approvals
         (user_id, preferred_organization_id, email, full_name, status, decided_by, decided_at)
       VALUES ($1, $2, $3, $4, 'approved', $1, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE SET
         status = CASE WHEN public.account_approvals.status = 'revoked'
                       THEN 'revoked' ELSE 'approved' END,
         email = COALESCE(EXCLUDED.email, public.account_approvals.email),
         full_name = COALESCE(EXCLUDED.full_name, public.account_approvals.full_name),
         updated_at = CURRENT_TIMESTAMP
       WHERE public.account_approvals.status <> 'revoked';`,
      [
        user.userId,
        user.organizationId,
        user.email ?? null,
        user.fullName ?? null,
      ],
    );
  }
}
