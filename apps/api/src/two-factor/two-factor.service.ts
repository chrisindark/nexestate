import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { generateSecret, generateURI, verify as verifyOtp } from 'otplib';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import {
  AppConfigService,
  DEV_TWO_FACTOR_SECRET,
} from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import {
  TWO_FACTOR_INVALID_CODE,
  TWO_FACTOR_LOCKED,
  type TwoFactorFactorStatus,
  type TwoFactorState,
} from './two-factor.constants.js';

interface RecoveryCodeHash {
  hash: string;
  salt: string;
}

interface TwoFactorRow {
  userId: string;
  secretEncrypted: string | null;
  status: TwoFactorFactorStatus;
  recoveryCodes: RecoveryCodeHash[];
  failedAttempts: number;
  lockedUntil: string | Date | null;
  lastTotpStep: number | null;
  skippedAt: string | Date | null;
  enabledAt: string | Date | null;
}

interface SaveRow {
  userId: string;
  secretEncrypted: string | null;
  status: TwoFactorFactorStatus;
  recoveryCodes: RecoveryCodeHash[];
  failedAttempts: number;
  lockedUntil: Date | null;
  lastTotpStep: number | null;
  skippedAt: Date | null;
  enabledAt: Date | null;
}

const TOTP_PERIOD_SECONDS = 30;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const RECOVERY_CODE_COUNT = 8;

const ROW_COLUMNS = `
  user_id AS "userId",
  secret_encrypted AS "secretEncrypted",
  status,
  recovery_codes AS "recoveryCodes",
  failed_attempts AS "failedAttempts",
  locked_until AS "lockedUntil",
  last_totp_step AS "lastTotpStep",
  skipped_at AS "skippedAt",
  enabled_at AS "enabledAt"`;

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function asDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  return value instanceof Date ? value : new Date(value);
}

/**
 * Owns TOTP enrollment, verification grants and recovery codes. Secrets are
 * encrypted at rest; the only plaintext copy is shown once during enrollment.
 */
@Injectable()
export class TwoFactorService implements OnModuleInit {
  private readonly logger = new Logger(TwoFactorService.name);
  private readonly encryptionKey: crypto.KeyObject;
  private readonly signingKey: Uint8Array;
  private readonly issuer: string;
  private readonly grantTtlSeconds: number;

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {
    const cfg = this.config.get('twoFactor', { infer: true });
    this.encryptionKey = crypto.createSecretKey(
      crypto.scryptSync(cfg.secret, 'nexestate-totp-encryption', 32),
    );
    this.signingKey = crypto.scryptSync(cfg.secret, 'nexestate-totp-grant', 32);
    this.issuer = cfg.issuer;
    this.grantTtlSeconds = cfg.grantTtlSeconds;
  }

  onModuleInit(): void {
    const cfg = this.config.get('twoFactor', { infer: true });
    if (
      this.config.get('app.isProduction', { infer: true }) &&
      cfg.secret === DEV_TWO_FACTOR_SECRET
    ) {
      this.logger.error(
        'TWO_FACTOR_SECRET is unset in production; set a long random value before enabling 2FA.',
      );
    }
  }

  private encrypt(secret: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const payload = Buffer.concat([
      cipher.update(secret, 'utf8'),
      cipher.final(),
    ]);
    return [
      iv.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
      payload.toString('base64url'),
    ].join('.');
  }

  private decrypt(value: string): string {
    const [ivPart, tagPart, payloadPart] = value.split('.');
    if (!ivPart || !tagPart || !payloadPart) {
      throw new ServiceUnavailableException('Stored 2FA secret is unreadable.');
    }
    try {
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        this.encryptionKey,
        Buffer.from(ivPart, 'base64url'),
      );
      decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
      return Buffer.concat([
        decipher.update(Buffer.from(payloadPart, 'base64url')),
        decipher.final(),
      ]).toString('utf8');
    } catch {
      throw new ServiceUnavailableException('Stored 2FA secret is unreadable.');
    }
  }

  private hashRecoveryCode(code: string, salt: string): string {
    return crypto.scryptSync(code, salt, 32).toString('hex');
  }

  private async findRow(userId: string): Promise<TwoFactorRow | undefined> {
    const res = await this.db.userContextQuery<TwoFactorRow>(
      { userId },
      `SELECT ${ROW_COLUMNS} FROM public.user_two_factors WHERE user_id = $1 LIMIT 1;`,
      [userId],
    );
    const row = res.rows[0];
    if (!row) return undefined;
    return {
      ...row,
      recoveryCodes: Array.isArray(row.recoveryCodes) ? row.recoveryCodes : [],
      // PostgreSQL BIGINT arrives as a string from node-postgres.
      lastTotpStep:
        row.lastTotpStep === null || row.lastTotpStep === undefined
          ? null
          : Number(row.lastTotpStep),
    };
  }

  private async saveRow(row: SaveRow): Promise<void> {
    await this.db.userContextQuery(
      { userId: row.userId },
      `INSERT INTO public.user_two_factors (
         user_id, secret_encrypted, status, recovery_codes, failed_attempts,
         locked_until, last_totp_step, skipped_at, enabled_at
       )
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id) DO UPDATE SET
         secret_encrypted = EXCLUDED.secret_encrypted,
         status = EXCLUDED.status,
         recovery_codes = EXCLUDED.recovery_codes,
         failed_attempts = EXCLUDED.failed_attempts,
         locked_until = EXCLUDED.locked_until,
         last_totp_step = EXCLUDED.last_totp_step,
         skipped_at = EXCLUDED.skipped_at,
         enabled_at = EXCLUDED.enabled_at,
         updated_at = CURRENT_TIMESTAMP;`,
      [
        row.userId,
        row.secretEncrypted,
        row.status,
        JSON.stringify(row.recoveryCodes),
        row.failedAttempts,
        row.lockedUntil,
        row.lastTotpStep,
        row.skippedAt,
        row.enabledAt,
      ],
    );
  }

  private assertConfigured(): void {
    const cfg = this.config.get('twoFactor', { infer: true });
    if (
      this.config.get('app.isProduction', { infer: true }) &&
      cfg.secret === DEV_TWO_FACTOR_SECRET
    ) {
      throw new ServiceUnavailableException(
        'Two-factor authentication is not configured on this server.',
      );
    }
  }

  private assertUnlocked(row: TwoFactorRow): void {
    if (row.lockedUntil && new Date(row.lockedUntil).getTime() > Date.now()) {
      throw new ForbiddenException(TWO_FACTOR_LOCKED);
    }
  }

  private async registerFailure(
    row: TwoFactorRow,
    user?: AuthenticatedUser,
  ): Promise<never> {
    const attempts = row.failedAttempts + 1;
    const lockedUntil =
      attempts >= MAX_FAILED_ATTEMPTS
        ? new Date(Date.now() + LOCK_MINUTES * 60_000)
        : null;
    await this.saveRow({
      userId: row.userId,
      secretEncrypted: row.secretEncrypted,
      status: row.status,
      recoveryCodes: row.recoveryCodes,
      failedAttempts: lockedUntil ? 0 : attempts,
      lockedUntil,
      lastTotpStep: row.lastTotpStep,
      skippedAt: asDate(row.skippedAt),
      enabledAt: asDate(row.enabledAt),
    });
    if (lockedUntil) {
      await this.audit.record({
        category: 'auth',
        action: 'auth.totp.locked',
        organizationId: user?.organizationId ?? null,
        user: user ?? null,
        actorUserId: row.userId,
        resourceType: 'two_factor',
        resourceId: row.userId,
        metadata: { lockMinutes: LOCK_MINUTES },
      });
      throw new ForbiddenException(TWO_FACTOR_LOCKED);
    }
    throw new UnauthorizedException(TWO_FACTOR_INVALID_CODE);
  }

  private async verifyTotp(
    secret: string,
    code: string,
    afterTimeStep?: number | null,
  ): Promise<{ valid: boolean; timeStep: number | null }> {
    if (!/^\d{6}$/.test(code)) return { valid: false, timeStep: null };
    const result = await verifyOtp({
      secret,
      token: code,
      epochTolerance: TOTP_PERIOD_SECONDS,
      ...(afterTimeStep !== null && afterTimeStep !== undefined
        ? { afterTimeStep }
        : {}),
    });
    return result.valid
      ? {
          valid: true,
          timeStep: 'timeStep' in result ? result.timeStep : null,
        }
      : { valid: false, timeStep: null };
  }

  private normalizeRecoveryCode(code: string): string {
    return code.trim().toUpperCase().replace(/[\s-]/g, '');
  }

  private async consumeRecoveryCode(
    row: TwoFactorRow,
    code: string,
  ): Promise<boolean> {
    const normalized = this.normalizeRecoveryCode(code);
    let matched = false;
    const remaining: RecoveryCodeHash[] = [];
    for (const entry of row.recoveryCodes) {
      if (!matched && entry.salt && entry.hash) {
        const candidate = this.hashRecoveryCode(normalized, entry.salt);
        const a = Buffer.from(candidate, 'hex');
        const b = Buffer.from(entry.hash, 'hex');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          matched = true;
          continue;
        }
      }
      remaining.push(entry);
    }
    if (matched) {
      row.recoveryCodes = remaining;
    }
    return matched;
  }

  async getState(
    userId: string,
    grantVerified: boolean,
  ): Promise<TwoFactorState> {
    const row = await this.findRow(userId);
    return {
      enabled: row?.status === 'enabled',
      pending: row?.status === 'pending',
      skipped: Boolean(row?.skippedAt),
      verified: grantVerified,
      enabledAt: toIso(row?.enabledAt),
    };
  }

  async startSetup(user: AuthenticatedUser): Promise<{
    secret: string;
    otpauthUrl: string;
  }> {
    this.assertConfigured();
    const row = await this.findRow(user.userId);
    if (row?.status === 'enabled') {
      throw new ConflictException(
        'Two-factor authentication is already enabled.',
      );
    }
    const secret = generateSecret();
    const otpauthUrl = generateURI({
      strategy: 'totp',
      issuer: this.issuer,
      label: user.email ?? user.userId,
      secret,
    });
    await this.saveRow({
      userId: user.userId,
      secretEncrypted: this.encrypt(secret),
      status: 'pending',
      recoveryCodes: [],
      failedAttempts: 0,
      lockedUntil: null,
      lastTotpStep: null,
      skippedAt: null,
      enabledAt: null,
    });
    return { secret, otpauthUrl };
  }

  async confirmSetup(
    user: AuthenticatedUser,
    code: string,
  ): Promise<{ enabled: true; recoveryCodes: string[]; token: string }> {
    this.assertConfigured();
    const row = await this.findRow(user.userId);
    if (!row || row.status !== 'pending' || !row.secretEncrypted) {
      throw new BadRequestException('Start 2FA setup before confirming it.');
    }
    this.assertUnlocked(row);
    const confirmed = await this.verifyTotp(
      this.decrypt(row.secretEncrypted),
      code,
    );
    if (!confirmed.valid) {
      return this.registerFailure(row, user);
    }

    const plaintext: string[] = [];
    const hashes: RecoveryCodeHash[] = [];
    for (let i = 0; i < RECOVERY_CODE_COUNT; i += 1) {
      const value = crypto.randomBytes(5).toString('hex').toUpperCase();
      const salt = crypto.randomBytes(16).toString('hex');
      plaintext.push(value);
      hashes.push({ salt, hash: this.hashRecoveryCode(value, salt) });
    }
    await this.saveRow({
      userId: user.userId,
      secretEncrypted: row.secretEncrypted,
      status: 'enabled',
      recoveryCodes: hashes,
      failedAttempts: 0,
      lockedUntil: null,
      lastTotpStep: confirmed.timeStep,
      skippedAt: null,
      enabledAt: new Date(),
    });
    await this.audit.record({
      category: 'auth',
      action: 'auth.totp.enabled',
      organizationId: user.organizationId,
      user,
      resourceType: 'two_factor',
      resourceId: user.userId,
    });
    return {
      enabled: true,
      recoveryCodes: plaintext,
      token: await this.createGrant(user),
    };
  }

  async skipSetup(user: AuthenticatedUser): Promise<{ skipped: true }> {
    const row = await this.findRow(user.userId);
    if (row?.status === 'enabled') {
      throw new ConflictException(
        'Two-factor authentication is already enabled.',
      );
    }
    await this.saveRow({
      userId: user.userId,
      secretEncrypted: null,
      status: 'skipped',
      recoveryCodes: [],
      failedAttempts: 0,
      lockedUntil: null,
      lastTotpStep: null,
      skippedAt: new Date(),
      enabledAt: null,
    });
    await this.audit.record({
      category: 'auth',
      action: 'auth.totp.skipped',
      organizationId: user.organizationId,
      user,
      resourceType: 'two_factor',
      resourceId: user.userId,
    });
    return { skipped: true };
  }

  /** Verifies a login challenge and issues a short-lived signed grant. */
  async verifyChallenge(
    user: AuthenticatedUser,
    code: string,
    recoveryCode?: string,
  ): Promise<{ token: string }> {
    this.assertConfigured();
    const row = await this.findRow(user.userId);
    if (!row || row.status !== 'enabled' || !row.secretEncrypted) {
      throw new BadRequestException(
        'Two-factor authentication is not enabled.',
      );
    }
    this.assertUnlocked(row);

    const totpResult = recoveryCode
      ? null
      : await this.verifyTotp(
          this.decrypt(row.secretEncrypted),
          code,
          row.lastTotpStep,
        );
    const accepted = recoveryCode
      ? await this.consumeRecoveryCode(row, recoveryCode)
      : Boolean(totpResult?.valid);
    if (accepted) {
      await this.saveRow({
        userId: user.userId,
        secretEncrypted: row.secretEncrypted,
        status: row.status,
        recoveryCodes: row.recoveryCodes,
        failedAttempts: 0,
        lockedUntil: null,
        lastTotpStep: totpResult?.timeStep ?? row.lastTotpStep,
        skippedAt: asDate(row.skippedAt),
        enabledAt: asDate(row.enabledAt),
      });
      await this.audit.record({
        category: 'auth',
        action: 'auth.totp.verified',
        organizationId: user.organizationId,
        user,
        resourceType: 'two_factor',
        resourceId: user.userId,
        metadata: { method: recoveryCode ? 'recovery_code' : 'totp' },
      });
      return { token: await this.createGrant(user) };
    }
    return this.registerFailure(row, user);
  }

  /**
   * Fresh step-up TOTP verification for destructive platform-admin actions
   * (e.g. hard-purging a workspace). Always requires 2FA to be enabled and
   * rejects long-lived session grants in favor of a fresh authenticator code.
   */
  async verifyStepUpCode(
    user: AuthenticatedUser,
    code?: string,
    recoveryCode?: string,
  ): Promise<{ method: 'totp' | 'recovery_code' }> {
    this.assertConfigured();
    const row = await this.findRow(user.userId);
    if (!row || row.status !== 'enabled' || !row.secretEncrypted) {
      throw new ForbiddenException(
        'Enable TOTP two-factor authentication on your admin account before performing this action.',
      );
    }
    this.assertUnlocked(row);

    const trimmedRecovery = recoveryCode?.trim();
    const trimmedCode = code?.trim() ?? '';
    if (!trimmedRecovery && !trimmedCode) {
      throw new BadRequestException(
        'Enter a fresh 6-digit authenticator code or backup recovery code.',
      );
    }

    const totpResult = trimmedRecovery
      ? null
      : await this.verifyTotp(
          this.decrypt(row.secretEncrypted),
          trimmedCode,
          row.lastTotpStep,
        );
    const accepted = trimmedRecovery
      ? await this.consumeRecoveryCode(row, trimmedRecovery)
      : Boolean(totpResult?.valid);

    if (!accepted) {
      return this.registerFailure(row, user);
    }

    await this.saveRow({
      userId: user.userId,
      secretEncrypted: row.secretEncrypted,
      status: row.status,
      recoveryCodes: row.recoveryCodes,
      failedAttempts: 0,
      lockedUntil: null,
      lastTotpStep: totpResult?.timeStep ?? row.lastTotpStep,
      skippedAt: asDate(row.skippedAt),
      enabledAt: asDate(row.enabledAt),
    });

    await this.audit.record({
      category: 'auth',
      action: 'auth.totp.step_up_verified',
      organizationId: user.organizationId,
      user,
      resourceType: 'two_factor',
      resourceId: user.userId,
      metadata: { method: trimmedRecovery ? 'recovery_code' : 'totp' },
    });

    return { method: trimmedRecovery ? 'recovery_code' : 'totp' };
  }

  async disable(
    user: AuthenticatedUser,
    code: string,
  ): Promise<{ disabled: true }> {
    this.assertConfigured();
    const row = await this.findRow(user.userId);
    if (!row || row.status !== 'enabled' || !row.secretEncrypted) {
      throw new BadRequestException(
        'Two-factor authentication is not enabled.',
      );
    }
    this.assertUnlocked(row);
    const verified = await this.verifyTotp(
      this.decrypt(row.secretEncrypted),
      code,
    );
    if (!verified.valid) {
      return this.registerFailure(row, user);
    }
    await this.saveRow({
      userId: user.userId,
      secretEncrypted: null,
      status: 'disabled',
      recoveryCodes: [],
      failedAttempts: 0,
      lockedUntil: null,
      lastTotpStep: null,
      skippedAt: null,
      enabledAt: null,
    });
    await this.audit.record({
      category: 'auth',
      action: 'auth.totp.disabled',
      organizationId: user.organizationId,
      user,
      resourceType: 'two_factor',
      resourceId: user.userId,
    });
    return { disabled: true };
  }

  async createGrant(user: AuthenticatedUser): Promise<string> {
    return new SignJWT({ organizationId: user.organizationId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.userId)
      .setIssuer('nexestate')
      .setAudience('nexestate-totp')
      .setIssuedAt()
      .setExpirationTime(Math.floor(Date.now() / 1000) + this.grantTtlSeconds)
      .sign(this.signingKey);
  }

  async isGrantValid(token: string, userId: string): Promise<boolean> {
    try {
      const { payload } = await jwtVerify(token, this.signingKey, {
        algorithms: ['HS256'],
        issuer: 'nexestate',
        audience: 'nexestate-totp',
      });
      return payload.sub === userId;
    } catch {
      return false;
    }
  }
}
