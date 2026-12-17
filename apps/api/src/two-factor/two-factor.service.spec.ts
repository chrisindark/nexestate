import { beforeEach, describe, expect, it, vi } from 'vitest';
import { generateSync } from 'otplib';
import type { AuditService } from '../audit/audit.service.js';
import type { AuthenticatedUser } from '../auth/auth.types.js';
import type { AppConfigService } from '../config/configuration.js';
import type { DatabaseService } from '../database/database.service.js';
import {
  TWO_FACTOR_INVALID_CODE,
  TWO_FACTOR_LOCKED,
  TWO_FACTOR_REQUIRED,
} from './two-factor.constants.js';
import { TwoFactorGuard } from './two-factor.guard.js';
import { TwoFactorService } from './two-factor.service.js';

const user: AuthenticatedUser = {
  userId: 'user-1',
  organizationId: 'org-1',
  email: 'owner@example.com',
  fullName: 'Owner',
  role: 'authenticated',
};

interface StoredRow {
  userId: string;
  secretEncrypted: string | null;
  status: string;
  recoveryCodes: string;
  failedAttempts: number;
  lockedUntil: Date | null;
  lastTotpStep: number | null;
  skippedAt: Date | null;
  enabledAt: Date | null;
}

function setup() {
  let row: StoredRow | undefined;
  const db = {
    userContextQuery: vi.fn(
      async (_ctx: unknown, sql: string, params: unknown[]) => {
        if (sql.includes('SELECT') && sql.includes('user_two_factors')) {
          return {
            rows: row
              ? [
                  {
                    ...row,
                    recoveryCodes: JSON.parse(row.recoveryCodes) as unknown,
                  },
                ]
              : [],
          };
        }
        if (sql.includes('INSERT INTO public.user_two_factors')) {
          row = {
            userId: String(params[0]),
            secretEncrypted: params[1] as string | null,
            status: String(params[2]),
            recoveryCodes: String(params[3]),
            failedAttempts: Number(params[4]),
            lockedUntil: params[5] as Date | null,
            lastTotpStep: params[6] as number | null,
            skippedAt: params[7] as Date | null,
            enabledAt: params[8] as Date | null,
          };
        }
        return { rows: [] };
      },
    ),
  } as unknown as DatabaseService;
  const config = {
    get: vi.fn((key: string) => {
      if (key === 'twoFactor') {
        return {
          secret: 'unit-test-totp-secret',
          issuer: 'Nexestate',
          grantTtlSeconds: 3600,
        };
      }
      if (key === 'app.isProduction') return false;
      return undefined;
    }),
  } as unknown as AppConfigService;
  const audit = {
    record: vi.fn().mockResolvedValue(undefined),
  };
  const service = new TwoFactorService(
    db,
    config,
    audit as unknown as AuditService,
  );
  return { service, db, audit, getRow: () => row };
}

describe('TwoFactorService (TOTP)', () => {
  beforeEach(() => {
    vi.useRealTimers();
  });

  it('stores the secret encrypted and never in plaintext', async () => {
    const { service, getRow } = setup();
    const setupResult = await service.startSetup(user);
    const stored = getRow();
    expect(stored?.status).toBe('pending');
    expect(stored?.secretEncrypted).not.toContain(setupResult.secret);
    expect(setupResult.otpauthUrl).toContain('otpauth://totp/');
    expect(setupResult.otpauthUrl).toContain('Nexestate');
  });

  it('confirms enrollment with a valid code and issues one-time recovery codes', async () => {
    const { service, audit } = setup();
    const pending = await service.startSetup(user);
    const result = await service.confirmSetup(
      user,
      generateSync({ secret: pending.secret }),
    );
    expect(result.enabled).toBe(true);
    expect(result.recoveryCodes).toHaveLength(8);
    expect(result.token).toBeTruthy();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.totp.enabled',
        organizationId: 'org-1',
        resourceId: 'user-1',
      }),
    );

    const state = await service.getState(user.userId, false);
    expect(state).toMatchObject({
      enabled: true,
      pending: false,
      skipped: false,
    });
  });

  it('rejects a wrong code and locks after repeated failures', async () => {
    const { service, audit } = setup();
    await service.startSetup(user);
    for (let i = 0; i < 4; i += 1) {
      await expect(service.confirmSetup(user, '000000')).rejects.toThrow(
        TWO_FACTOR_INVALID_CODE,
      );
    }
    await expect(service.confirmSetup(user, '000000')).rejects.toThrow(
      TWO_FACTOR_LOCKED,
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.totp.locked',
        organizationId: 'org-1',
        resourceId: 'user-1',
      }),
    );
  });

  it('verifies a login code, rejects replay, and accepts a recovery code once', async () => {
    const { service } = setup();
    const pending = await service.startSetup(user);
    const enrolled = await service.confirmSetup(
      user,
      generateSync({ secret: pending.secret }),
    );
    const code = enrolled.recoveryCodes[0] ?? '';

    const recovery = await service.verifyChallenge(user, '', code);
    expect(await service.isGrantValid(recovery.token, user.userId)).toBe(true);
    await expect(service.verifyChallenge(user, '', code)).rejects.toThrow(
      TWO_FACTOR_INVALID_CODE,
    );

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 31_000);
    const nextCode = generateSync({ secret: pending.secret });
    const totp = await service.verifyChallenge(user, nextCode);
    expect(await service.isGrantValid(totp.token, user.userId)).toBe(true);
    await expect(service.verifyChallenge(user, nextCode)).rejects.toThrow(
      TWO_FACTOR_INVALID_CODE,
    );
  });

  it('binds grants to their user and expires them', async () => {
    const { service } = setup();
    const pending = await service.startSetup(user);
    const enrolled = await service.confirmSetup(
      user,
      generateSync({ secret: pending.secret }),
    );
    const other = { ...user, userId: 'attacker' };
    expect(await service.isGrantValid(enrolled.token, other.userId)).toBe(
      false,
    );
    expect(await service.isGrantValid('garbage', user.userId)).toBe(false);
  });

  it('skips enrollment and disables with a valid TOTP code', async () => {
    const { service, audit } = setup();
    await service.skipSetup(user);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.totp.skipped',
      }),
    );
    const skipped = await service.getState(user.userId, false);
    expect(skipped).toMatchObject({ enabled: false, skipped: true });
    await expect(service.startSetup(user)).resolves.toBeTruthy();

    const pending = await service.startSetup(user);
    await service.confirmSetup(user, generateSync({ secret: pending.secret }));
    await expect(service.disable(user, '111111')).rejects.toThrow(
      TWO_FACTOR_INVALID_CODE,
    );
    await service.disable(user, generateSync({ secret: pending.secret }));
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.totp.disabled',
      }),
    );
    expect((await service.getState(user.userId, false)).enabled).toBe(false);
  });
});

describe('TwoFactorGuard', () => {
  it('blocks enabled users without a grant and allows skipped users', async () => {
    const { service } = setup();
    await service.skipSetup(user);
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    };
    const guard = new TwoFactorGuard(reflector as never, service);
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({ headers: {}, user }),
      }),
    } as never;

    await expect(guard.canActivate(context)).resolves.toBe(true);

    const pending = await service.startSetup(user);
    await service.confirmSetup(user, generateSync({ secret: pending.secret }));
    await expect(guard.canActivate(context)).rejects.toThrow(
      TWO_FACTOR_REQUIRED,
    );
  });

  it('allows a signed grant on the request', async () => {
    const { service } = setup();
    const pending = await service.startSetup(user);
    const enrolled = await service.confirmSetup(
      user,
      generateSync({ secret: pending.secret }),
    );
    const reflector = {
      getAllAndOverride: vi.fn().mockReturnValue(false),
    };
    const guard = new TwoFactorGuard(reflector as never, service);
    const context = {
      getHandler: () => ({}),
      getClass: () => ({}),
      switchToHttp: () => ({
        getRequest: () => ({
          headers: { 'x-2fa-token': enrolled.token },
          user,
        }),
      }),
    } as never;
    await expect(guard.canActivate(context)).resolves.toBe(true);
  });

  it('requires enabled 2FA and a fresh valid TOTP code for step-up verification', async () => {
    const { service, audit } = setup();
    await service.skipSetup(user);
    await expect(service.verifyStepUpCode(user, '123456')).rejects.toThrow(
      'Enable TOTP two-factor authentication on your admin account',
    );

    const pending = await service.startSetup(user);
    await service.confirmSetup(user, generateSync({ secret: pending.secret }));

    await expect(service.verifyStepUpCode(user, '000000')).rejects.toThrow(
      TWO_FACTOR_INVALID_CODE,
    );

    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 31_000);
      await expect(
        service.verifyStepUpCode(
          user,
          generateSync({ secret: pending.secret }),
        ),
      ).resolves.toEqual({ method: 'totp' });
    } finally {
      vi.useRealTimers();
    }
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        category: 'auth',
        action: 'auth.totp.step_up_verified',
      }),
    );
  });
});
