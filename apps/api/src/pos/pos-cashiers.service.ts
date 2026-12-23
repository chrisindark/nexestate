import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { SignJWT, jwtVerify } from 'jose';
import type pg from 'pg';
import { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type {
  PosCashier,
  PosCashierListResponse,
  PosCashierRole,
  PosCashierSession,
  PosCashierSettings,
} from '../common/types.js';
import { AppConfigService } from '../config/configuration.js';
import { DatabaseService } from '../database/database.service.js';
import type {
  CreateCashierDto,
  UpdateCashierDto,
  UpdateCashierSettingsDto,
  VerifyCashierPinDto,
} from './dto/cashier.dto.js';

export const POS_CASHIER_TOKEN_HEADER = 'x-pos-cashier-token';

const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8-hour shift
const MAX_PIN_ATTEMPTS = 5;
const LOCK_MINUTES = 10;

interface CashierDbRow {
  id: string;
  organization_id: string;
  business_id: string;
  display_name: string;
  role: PosCashierRole;
  pin_hash: string;
  pin_salt: string;
  pin_fingerprint: string | null;
  is_active: boolean;
  hide_cost_profit?: boolean;
  failed_attempts: number;
  locked_until: Date | string | null;
  last_used_at: Date | string | null;
  token_version: number;
  created_at: Date | string;
}

type CashierPublicRow = Omit<
  CashierDbRow,
  'pin_hash' | 'pin_salt' | 'failed_attempts' | 'pin_fingerprint'
>;

const CASHIER_RETURNING_COLS =
  'id, organization_id, business_id, display_name, role, is_active, hide_cost_profit, locked_until, last_used_at, token_version, created_at';

export type ManagerOverrideResult =
  | { ok: true; manager: VerifiedCashierActor }
  | { ok: false; kind: 'bad_pin' | 'locked' | 'not_eligible' };

interface BusinessPinSettingsRow {
  id: string;
  require_cashier_pin: boolean;
  cashier_discount_limit_bps: number;
}

export interface VerifiedCashierActor {
  cashierId: string;
  displayName: string;
  role: PosCashierRole;
  hideCostProfit?: boolean;
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function mapCashier(row: CashierPublicRow): PosCashier {
  return {
    id: row.id,
    organizationId: row.organization_id,
    businessId: row.business_id,
    displayName: row.display_name,
    role: row.role,
    isActive: row.is_active,
    hideCostProfit: Boolean(row.hide_cost_profit),
    lockedUntil: toIso(row.locked_until),
    lastUsedAt: toIso(row.last_used_at),
    tokenVersion: Number(row.token_version ?? 0),
    createdAt: toIso(row.created_at) ?? new Date().toISOString(),
  };
}

function conflictFromUniqueViolation(error: unknown): ConflictException | null {
  if (!(error instanceof Error)) return null;
  const pgError = error as Error & { code?: string; constraint?: string };
  if (pgError.code !== '23505') return null;
  if (pgError.constraint?.includes('pin_fp')) {
    return new ConflictException(
      'Another active cashier on this shop already uses this PIN. Choose a unique PIN.',
    );
  }
  return new ConflictException(
    'An active cashier with this name or PIN already exists for this shop.',
  );
}

function hashPin(pin: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, actualSalt, 32).toString('hex');
  return { salt: actualSalt, hash };
}

function verifyPinHash(pin: string, salt: string, storedHash: string): boolean {
  const candidate = crypto.scryptSync(pin, salt, 32);
  const stored = Buffer.from(storedHash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

@Injectable()
export class PosCashiersService {
  private readonly logger = new Logger(PosCashiersService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
  ) {}

  private signingKey(): Uint8Array {
    const cookieSecret = this.config.get('app.cookieSecret', { infer: true });
    return crypto
      .createHash('sha256')
      .update(`${cookieSecret}:pos-cashier-v1`)
      .digest();
  }

  /**
   * Keyed blind index of a PIN (HMAC over org+business+PIN). Salted scrypt
   * hashes cannot be compared across rows, so uniqueness among active
   * cashiers is enforced on this fingerprint (partial unique index in
   * migration 032) instead of an O(n) scrypt scan.
   */
  private fingerprintPin(
    orgId: string,
    businessId: string,
    pin: string,
  ): string {
    const cookieSecret = this.config.get('app.cookieSecret', { infer: true });
    const key = crypto
      .createHash('sha256')
      .update(`${cookieSecret}:pos-cashier-pin-fingerprint-v1`)
      .digest();
    return crypto
      .createHmac('sha256', key)
      .update(`${orgId}:${businessId}:${pin}`)
      .digest('hex');
  }

  private async signSessionToken(cashier: PosCashier): Promise<{
    token: string;
    expiresAt: string;
  }> {
    const expEpoch = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
    const token = await new SignJWT({
      typ: 'pos_cashier',
      orgId: cashier.organizationId,
      businessId: cashier.businessId,
      name: cashier.displayName,
      role: cashier.role,
      tv: cashier.tokenVersion,
    })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(cashier.id)
      .setIssuedAt()
      .setExpirationTime(expEpoch)
      .sign(this.signingKey());

    return {
      token,
      expiresAt: new Date(expEpoch * 1000).toISOString(),
    };
  }

  private async assertPinFingerprintAvailable(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
    fingerprint: string,
    excludeCashierId?: string,
  ): Promise<void> {
    const res = await client.query<{ id: string }>(
      `SELECT id FROM pos_cashiers
       WHERE organization_id = $1 AND business_id = $2
         AND is_active = TRUE AND pin_fingerprint = $3
         AND ($4::text IS NULL OR id != $4)
       LIMIT 1`,
      [orgId, businessId, fingerprint, excludeCashierId ?? null],
    );
    if (res.rows.length > 0) {
      throw new ConflictException(
        'Another active cashier on this shop already uses this PIN. Choose a unique PIN.',
      );
    }
  }

  private async getSettingsInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
  ): Promise<PosCashierSettings> {
    const res = await client.query<BusinessPinSettingsRow>(
      `SELECT id, require_cashier_pin, cashier_discount_limit_bps
       FROM businesses
       WHERE organization_id = $1 AND id = $2`,
      [orgId, businessId],
    );
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundException(`Business '${businessId}' not found.`);
    }
    return {
      businessId: row.id,
      requireCashierPin: row.require_cashier_pin === true,
      cashierDiscountLimitBps: Number(row.cashier_discount_limit_bps ?? 1000),
    };
  }

  async listCashiersAndSettings(
    orgId: string,
    businessId: string,
  ): Promise<PosCashierListResponse> {
    return this.db.tenantTransaction(orgId, async (client) => {
      const settings = await this.getSettingsInTx(client, orgId, businessId);
      const res = await client.query<CashierPublicRow>(
        `SELECT ${CASHIER_RETURNING_COLS}
         FROM pos_cashiers
         WHERE organization_id = $1 AND business_id = $2
         ORDER BY is_active DESC, created_at ASC`,
        [orgId, businessId],
      );
      return {
        cashiers: res.rows.map(mapCashier),
        settings,
      };
    });
  }

  async createCashier(
    orgId: string,
    businessId: string,
    dto: CreateCashierDto,
    user?: AuthenticatedUser,
  ): Promise<PosCashier> {
    const displayName = dto.displayName.trim();
    const role: PosCashierRole = dto.role ?? 'cashier';
    const { salt, hash } = hashPin(dto.pin);
    const fingerprint = this.fingerprintPin(orgId, businessId, dto.pin);
    const id = `csh-${crypto.randomUUID().replace(/-/g, '').slice(0, 28)}`;

    const created = await this.db
      .tenantTransaction(orgId, async (client) => {
        await this.getSettingsInTx(client, orgId, businessId);
        await this.assertPinFingerprintAvailable(
          client,
          orgId,
          businessId,
          fingerprint,
        );

        const dupName = await client.query<{ id: string }>(
          `SELECT id FROM pos_cashiers
           WHERE organization_id = $1 AND business_id = $2
             AND is_active = TRUE AND LOWER(display_name) = LOWER($3)
           LIMIT 1`,
          [orgId, businessId, displayName],
        );
        if (dupName.rows.length > 0) {
          throw new ConflictException(
            `An active cashier named '${displayName}' already exists for this shop.`,
          );
        }

        const res = await client.query<CashierPublicRow>(
          `INSERT INTO pos_cashiers (
             id, organization_id, business_id, display_name, role, hide_cost_profit, pin_hash, pin_salt, pin_fingerprint, created_by
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING ${CASHIER_RETURNING_COLS}`,
          [
            id,
            orgId,
            businessId,
            displayName,
            role,
            dto.hideCostProfit === true,
            hash,
            salt,
            fingerprint,
            user?.userId ?? null,
          ],
        );
        return mapCashier(res.rows[0]);
      })
      .catch((error: unknown) => {
        const conflict = conflictFromUniqueViolation(error);
        if (conflict) throw conflict;
        throw error;
      });

    await this.audit.record({
      category: 'pos',
      action: 'pos.cashier.created',
      organizationId: orgId,
      user,
      resourceType: 'pos_cashier',
      resourceId: created.id,
      metadata: {
        businessId,
        displayName: created.displayName,
        role: created.role,
      },
    });

    return created;
  }

  async updateCashier(
    orgId: string,
    businessId: string,
    cashierId: string,
    dto: UpdateCashierDto,
    user?: AuthenticatedUser,
  ): Promise<PosCashier> {
    const updated = await this.db
      .tenantTransaction(orgId, async (client) => {
        const settings = await this.getSettingsInTx(client, orgId, businessId);
        const existingRes = await client.query<CashierDbRow>(
          `SELECT * FROM pos_cashiers
           WHERE organization_id = $1 AND business_id = $2 AND id = $3
           FOR UPDATE`,
          [orgId, businessId, cashierId],
        );
        const existing = existingRes.rows[0];
        if (!existing) {
          throw new NotFoundException(`Cashier '${cashierId}' not found.`);
        }

        const nextName = dto.displayName?.trim() ?? existing.display_name;
        const nextRole = dto.role ?? existing.role;
        const nextActive = dto.isActive ?? existing.is_active;
        const nextHideCostProfit =
          dto.hideCostProfit ?? Boolean(existing.hide_cost_profit);

        const countActiveExcludingSelf = async (managersOnly: boolean) => {
          const cntRes = await client.query<{ cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM pos_cashiers
             WHERE organization_id = $1 AND business_id = $2
               AND is_active = TRUE AND id != $3${managersOnly ? " AND role = 'manager'" : ''}`,
            [orgId, businessId, cashierId],
          );
          return Number(cntRes.rows[0]?.cnt ?? 0);
        };

        // While PIN unlock is required, never strand the till with zero
        // active cashiers, and never remove the last active manager
        // (voids/discount overrides would become impossible).
        if (settings.requireCashierPin && existing.is_active) {
          if (!nextActive) {
            if ((await countActiveExcludingSelf(false)) === 0) {
              throw new BadRequestException(
                'Cannot deactivate the last active cashier while cashier PIN unlock is required. Add another cashier or disable the PIN requirement first.',
              );
            }
            if (
              existing.role === 'manager' &&
              (await countActiveExcludingSelf(true)) === 0
            ) {
              throw new BadRequestException(
                'Cannot deactivate the last active Shift Manager while cashier PIN unlock is required.',
              );
            }
          } else if (
            existing.role === 'manager' &&
            nextRole === 'cashier' &&
            (await countActiveExcludingSelf(true)) === 0
          ) {
            throw new BadRequestException(
              'Cannot demote the last active Shift Manager while cashier PIN unlock is required.',
            );
          }
        }

        const pinPair = dto.pin ? hashPin(dto.pin) : null;
        const newFingerprint = dto.pin
          ? this.fingerprintPin(orgId, businessId, dto.pin)
          : null;

        if (newFingerprint && nextActive) {
          await this.assertPinFingerprintAvailable(
            client,
            orgId,
            businessId,
            newFingerprint,
            cashierId,
          );
        } else if (
          !existing.is_active &&
          nextActive &&
          existing.pin_fingerprint
        ) {
          // Reactivation without a PIN reset: the stored fingerprint must
          // still be unique among active cashiers (it may have been reused
          // by a replacement hire while this profile was inactive).
          await this.assertPinFingerprintAvailable(
            client,
            orgId,
            businessId,
            existing.pin_fingerprint,
            cashierId,
          );
        }

        if (nextActive) {
          const dupName = await client.query<{ id: string }>(
            `SELECT id FROM pos_cashiers
             WHERE organization_id = $1 AND business_id = $2
               AND is_active = TRUE AND LOWER(display_name) = LOWER($3)
               AND id != $4
             LIMIT 1`,
            [orgId, businessId, nextName, cashierId],
          );
          if (dupName.rows.length > 0) {
            throw new ConflictException(
              `Another active cashier named '${nextName}' already exists for this shop.`,
            );
          }
        }

        const resetLock = dto.unlock === true || pinPair !== null;
        // Revoke outstanding sessions when the PIN changes or the profile
        // is deactivated; resolution compares the token's tv claim.
        const bumpTokenVersion =
          pinPair !== null || (existing.is_active && !nextActive);

        const res = await client.query<CashierPublicRow>(
          `UPDATE pos_cashiers
           SET display_name = $1,
               role = $2,
               is_active = $3,
               pin_hash = COALESCE($4, pin_hash),
               pin_salt = COALESCE($5, pin_salt),
               failed_attempts = CASE WHEN $6 THEN 0 ELSE failed_attempts END,
               locked_until = CASE WHEN $6 THEN NULL ELSE locked_until END,
               pin_fingerprint = COALESCE($10, pin_fingerprint),
                token_version = token_version + CASE WHEN $11 THEN 1 ELSE 0 END,
                hide_cost_profit = $12,
                updated_at = CURRENT_TIMESTAMP
            WHERE organization_id = $7 AND business_id = $8 AND id = $9
            RETURNING ${CASHIER_RETURNING_COLS}`,
          [
            nextName,
            nextRole,
            nextActive,
            pinPair?.hash ?? null,
            pinPair?.salt ?? null,
            resetLock,
            orgId,
            businessId,
            cashierId,
            newFingerprint,
            bumpTokenVersion,
            nextHideCostProfit,
          ],
        );
        return mapCashier(res.rows[0]);
      })
      .catch((error: unknown) => {
        const conflict = conflictFromUniqueViolation(error);
        if (conflict) throw conflict;
        throw error;
      });

    await this.audit.record({
      category: 'pos',
      action: 'pos.cashier.updated',
      organizationId: orgId,
      user,
      resourceType: 'pos_cashier',
      resourceId: updated.id,
      metadata: {
        businessId,
        displayName: updated.displayName,
        role: updated.role,
        isActive: updated.isActive,
        hideCostProfit: Boolean(updated.hideCostProfit),
        pinReset: Boolean(dto.pin),
        unlocked: dto.unlock === true,
      },
    });

    return updated;
  }

  async updateSettings(
    orgId: string,
    businessId: string,
    dto: UpdateCashierSettingsDto,
    user?: AuthenticatedUser,
  ): Promise<PosCashierSettings> {
    if (
      dto.requireCashierPin === undefined &&
      dto.cashierDiscountLimitBps === undefined
    ) {
      throw new BadRequestException('No cashier settings changes provided.');
    }

    const updated = await this.db.tenantTransaction(orgId, async (client) => {
      const current = await this.getSettingsInTx(client, orgId, businessId);
      const nextRequire = dto.requireCashierPin ?? current.requireCashierPin;
      const nextLimit =
        dto.cashierDiscountLimitBps ?? current.cashierDiscountLimitBps;

      if (nextRequire) {
        const countRes = await client.query<{ cnt: number }>(
          `SELECT COUNT(*)::int AS cnt FROM pos_cashiers
           WHERE organization_id = $1 AND business_id = $2 AND is_active = TRUE`,
          [orgId, businessId],
        );
        if ((countRes.rows[0]?.cnt ?? 0) === 0) {
          throw new BadRequestException(
            'Add at least one active cashier before requiring cashier PINs at the counter.',
          );
        }
      }

      await client.query(
        `UPDATE businesses
         SET require_cashier_pin = $1,
             cashier_discount_limit_bps = $2,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $3 AND id = $4`,
        [nextRequire, nextLimit, orgId, businessId],
      );

      return {
        businessId,
        requireCashierPin: nextRequire,
        cashierDiscountLimitBps: nextLimit,
      };
    });

    await this.audit.record({
      category: 'pos',
      action: 'pos.cashier.settings_updated',
      organizationId: orgId,
      user,
      resourceType: 'business',
      resourceId: businessId,
      metadata: {
        requireCashierPin: updated.requireCashierPin,
        cashierDiscountLimitBps: updated.cashierDiscountLimitBps,
      },
    });

    return updated;
  }

  async verifyPin(
    orgId: string,
    businessId: string,
    dto: VerifyCashierPinDto,
    user?: AuthenticatedUser,
  ): Promise<PosCashierSession> {
    if (!dto.cashierId) {
      // Staff selection is mandatory: anonymous PIN-only matching would
      // bypass the per-cashier lockout (failures could not be attributed
      // to a profile to increment).
      throw new BadRequestException(
        'cashierId is required to unlock with a PIN.',
      );
    }
    const cashierId = dto.cashierId;

    const matched = await this.db.tenantTransaction(orgId, async (client) => {
      await this.getSettingsInTx(client, orgId, businessId);
      const res = await client.query<CashierDbRow>(
        `SELECT * FROM pos_cashiers
         WHERE organization_id = $1 AND business_id = $2 AND id = $3 AND is_active = TRUE
         FOR UPDATE`,
        [orgId, businessId, cashierId],
      );
      const target = res.rows[0];
      if (!target) {
        throw new NotFoundException('Active cashier profile not found.');
      }

      const now = new Date();
      if (target.locked_until && new Date(target.locked_until) > now) {
        throw new ForbiddenException(
          'This cashier profile is temporarily locked after too many wrong PINs. Try again shortly or ask a manager to unlock it.',
        );
      }

      if (!verifyPinHash(dto.pin, target.pin_salt, target.pin_hash)) {
        const nextAttempts = Number(target.failed_attempts ?? 0) + 1;
        const lockedUntil =
          nextAttempts >= MAX_PIN_ATTEMPTS
            ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString()
            : null;
        await client.query(
          `UPDATE pos_cashiers
           SET failed_attempts = $1,
               locked_until = $2,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $3 AND id = $4`,
          [nextAttempts, lockedUntil, orgId, target.id],
        );
        return null;
      }

      const updated = await client.query<CashierPublicRow>(
        `UPDATE pos_cashiers
         SET failed_attempts = 0,
             locked_until = NULL,
             last_used_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE organization_id = $1 AND id = $2
         RETURNING ${CASHIER_RETURNING_COLS}`,
        [orgId, target.id],
      );
      return mapCashier(updated.rows[0]);
    });

    if (!matched) {
      await this.audit.record({
        category: 'pos',
        action: 'pos.cashier.pin_failed',
        organizationId: orgId,
        user,
        resourceType: 'pos_cashier',
        resourceId: dto.cashierId ?? businessId,
        metadata: {
          businessId,
          cashierId: dto.cashierId ?? null,
          terminalLabel: dto.terminalLabel ?? null,
        },
      });
      throw new UnauthorizedException('Incorrect cashier PIN.');
    }

    const signed = await this.signSessionToken(matched);
    await this.audit.record({
      category: 'pos',
      action: 'pos.cashier.login',
      organizationId: orgId,
      user,
      resourceType: 'pos_cashier',
      resourceId: matched.id,
      metadata: {
        businessId,
        cashierId: matched.id,
        cashierName: matched.displayName,
        cashierRole: matched.role,
        terminalLabel: dto.terminalLabel ?? null,
      },
    });

    return {
      ...signed,
      cashier: matched,
    };
  }

  async lockCashierSession(
    orgId: string,
    businessId: string,
    rawToken: string | undefined,
    user?: AuthenticatedUser,
  ): Promise<{ locked: true }> {
    let cashier: VerifiedCashierActor | null = null;
    if (rawToken?.trim()) {
      try {
        const resolved = await this.resolveOptionalCashier(
          orgId,
          businessId,
          rawToken,
          false,
        );
        cashier = resolved.cashier;
      } catch {
        cashier = null;
      }
    }

    if (cashier) {
      // Server-side revocation: bumping token_version invalidates this and
      // every other outstanding session token for the cashier immediately,
      // not just the localStorage copy on this terminal.
      await this.db.tenantTransaction(orgId, async (client) => {
        await client.query(
          `UPDATE pos_cashiers
           SET token_version = token_version + 1,
               updated_at = CURRENT_TIMESTAMP
           WHERE organization_id = $1 AND business_id = $2 AND id = $3`,
          [orgId, businessId, cashier!.cashierId],
        );
      });
    }

    await this.audit.record({
      category: 'pos',
      action: 'pos.cashier.logout',
      organizationId: orgId,
      user,
      resourceType: 'pos_cashier',
      resourceId: cashier?.cashierId ?? businessId,
      metadata: {
        businessId,
        cashierId: cashier?.cashierId ?? null,
        cashierName: cashier?.displayName ?? null,
      },
    });

    return { locked: true };
  }

  async resolveOptionalCashier(
    orgId: string,
    businessId: string,
    rawToken: string | undefined,
    requireIfEnabled = false,
  ): Promise<{
    cashier: VerifiedCashierActor | null;
    settings: PosCashierSettings;
  }> {
    return this.db.tenantTransaction(orgId, async (client) =>
      this.resolveOptionalCashierInTx(
        client,
        orgId,
        businessId,
        rawToken,
        requireIfEnabled,
      ),
    );
  }

  async resolveOptionalCashierInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
    rawToken: string | undefined,
    requireIfEnabled = false,
  ): Promise<{
    cashier: VerifiedCashierActor | null;
    settings: PosCashierSettings;
  }> {
    const settings = await this.getSettingsInTx(client, orgId, businessId);
    const token = rawToken?.trim();

    if (!token) {
      if (requireIfEnabled && settings.requireCashierPin) {
        throw new ForbiddenException(
          'Cashier PIN unlock is required before operating this counter.',
        );
      }
      return { cashier: null, settings };
    }

    let payload: Record<string, unknown>;
    try {
      const verified = await jwtVerify(token, this.signingKey(), {
        algorithms: ['HS256'],
      });
      payload = verified.payload as Record<string, unknown>;
    } catch {
      throw new UnauthorizedException(
        'Cashier PIN session expired or invalid. Unlock with your PIN again.',
      );
    }

    const cashierId = typeof payload.sub === 'string' ? payload.sub : '';
    if (
      payload.typ !== 'pos_cashier' ||
      payload.orgId !== orgId ||
      payload.businessId !== businessId ||
      !cashierId
    ) {
      throw new UnauthorizedException(
        'Cashier PIN session does not match this shop. Re-unlock at the counter.',
      );
    }

    const rowRes = await client.query<{
      id: string;
      display_name: string;
      role: PosCashierRole;
      is_active: boolean;
      hide_cost_profit?: boolean;
      locked_until: Date | string | null;
      token_version: number;
    }>(
      `SELECT id, display_name, role, is_active, hide_cost_profit, locked_until, token_version
       FROM pos_cashiers
       WHERE organization_id = $1 AND business_id = $2 AND id = $3
       LIMIT 1`,
      [orgId, businessId, cashierId],
    );
    const row = rowRes.rows[0];
    if (!row || !row.is_active) {
      throw new UnauthorizedException(
        'This cashier profile is inactive or removed. Unlock with an active PIN.',
      );
    }

    // Tokens issued before migration 032 carry no tv claim; treat as v0 so
    // they expire naturally (max 8h) but are rejected once the version bumps.
    const tokenVersion = typeof payload.tv === 'number' ? payload.tv : 0;
    if (tokenVersion !== Number(row.token_version ?? 0)) {
      throw new UnauthorizedException(
        'Cashier PIN session has been revoked. Unlock with your PIN again.',
      );
    }
    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      throw new UnauthorizedException(
        'This cashier profile is temporarily locked after too many wrong PINs.',
      );
    }

    return {
      cashier: {
        cashierId: row.id,
        displayName: row.display_name,
        role: row.role,
        hideCostProfit: Boolean(row.hide_cost_profit),
      },
      settings,
    };
  }

  async hasActiveManagerInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
  ): Promise<boolean> {
    const res = await client.query<{ present: number }>(
      `SELECT 1 AS present FROM pos_cashiers
       WHERE organization_id = $1 AND business_id = $2
         AND is_active = TRUE AND role = 'manager'
       LIMIT 1`,
      [orgId, businessId],
    );
    return res.rows.length > 0;
  }

  /**
   * Targeted manager verification (managerCashierId + PIN). Bad-PIN failure
   * counting happens in `recordManagerOverrideFailure` after the caller's
   * transaction rolls back, so the increment is not lost with the rollback.
   */
  async verifyManagerOverridePinInTx(
    client: pg.PoolClient,
    orgId: string,
    businessId: string,
    managerCashierId: string,
    pin: string,
  ): Promise<ManagerOverrideResult> {
    const res = await client.query<CashierDbRow>(
      `SELECT * FROM pos_cashiers
       WHERE organization_id = $1 AND business_id = $2 AND id = $3
       FOR UPDATE`,
      [orgId, businessId, managerCashierId],
    );
    const row = res.rows[0];
    if (!row || !row.is_active || row.role !== 'manager') {
      return { ok: false, kind: 'not_eligible' };
    }
    if (row.locked_until && new Date(row.locked_until) > new Date()) {
      return { ok: false, kind: 'locked' };
    }
    if (!verifyPinHash(pin, row.pin_salt, row.pin_hash)) {
      return { ok: false, kind: 'bad_pin' };
    }

    await client.query(
      `UPDATE pos_cashiers
       SET failed_attempts = 0,
           locked_until = NULL,
           last_used_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE organization_id = $1 AND id = $2`,
      [orgId, row.id],
    );

    return {
      ok: true,
      manager: {
        cashierId: row.id,
        displayName: row.display_name,
        role: 'manager',
        hideCostProfit: Boolean(row.hide_cost_profit),
      },
    };
  }

  /**
   * Post-rollback bookkeeping for a rejected manager override: increments
   * the targeted manager's failed-attempt counter (locking at the threshold)
   * and writes the `pos.manager_override.rejected` audit event atomically
   * in its own transaction. Failures here are logged, never mask the
   * caller's original ForbiddenException.
   */
  async recordManagerOverrideFailure(
    orgId: string,
    businessId: string,
    user?: AuthenticatedUser,
    context?: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.db.tenantTransaction(orgId, async (client) => {
        const managerCashierId =
          typeof context?.managerCashierId === 'string'
            ? context.managerCashierId
            : null;
        if (context?.failureKind === 'bad_pin' && managerCashierId) {
          const res = await client.query<CashierDbRow>(
            `SELECT * FROM pos_cashiers
             WHERE organization_id = $1 AND business_id = $2 AND id = $3
             FOR UPDATE`,
            [orgId, businessId, managerCashierId],
          );
          const row = res.rows[0];
          if (row) {
            const now = new Date();
            const nextAttempts = Number(row.failed_attempts ?? 0) + 1;
            const lockedUntil =
              nextAttempts >= MAX_PIN_ATTEMPTS
                ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString()
                : row.locked_until
                  ? new Date(row.locked_until).toISOString()
                  : null;
            await client.query(
              `UPDATE pos_cashiers
               SET failed_attempts = $1,
                   locked_until = $2,
                   updated_at = CURRENT_TIMESTAMP
               WHERE organization_id = $3 AND id = $4`,
              [nextAttempts, lockedUntil, orgId, row.id],
            );
          }
        }

        await this.audit.record({
          client,
          category: 'pos',
          action: 'pos.manager_override.rejected',
          organizationId: orgId,
          user,
          resourceType: 'business',
          resourceId: businessId,
          metadata: { businessId, ...context },
        });
      });
    } catch (error) {
      this.logger.error(
        `Failed to record manager override rejection for business ${businessId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
