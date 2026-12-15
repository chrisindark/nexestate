import {
  type ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { SupabaseAuthService } from '../auth/supabase-auth.service.js';
import type { AppConfigService } from '../config/configuration.js';
import type { PlatformAccessService } from '../platform-access/platform-access.service.js';
import { InternalJobGuard } from './internal-job.guard.js';

function createContext(
  headers: Record<string, string | undefined>,
): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

function setup(cronSecret?: string) {
  const config = {
    get: vi.fn((key: string) =>
      key === 'jobs.cronSecret' ? cronSecret : undefined,
    ),
  };
  const authService = {
    isEnabled: vi.fn().mockReturnValue(true),
    verifyToken: vi.fn().mockResolvedValue({
      userId: 'admin-1',
      organizationId: 'org-1',
      email: 'admin@example.com',
      fullName: 'Admin',
      role: 'authenticated',
    }),
  };
  const platformAccess = {
    isPlatformAdmin: vi.fn().mockResolvedValue(true),
  };
  const guard = new InternalJobGuard(
    config as unknown as AppConfigService,
    authService as unknown as SupabaseAuthService,
    platformAccess as unknown as PlatformAccessService,
  );
  return { guard, authService, platformAccess };
}

describe('InternalJobGuard', () => {
  it('rejects unauthenticated requests when no secret or token is provided', async () => {
    const { guard } = setup('super-secret');
    await expect(guard.canActivate(createContext({}))).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('rejects wrong CRON_SECRET and allows matching x-cron-secret or Bearer', async () => {
    const { guard } = setup('super-secret');

    await expect(
      guard.canActivate(createContext({ 'x-cron-secret': 'wrong' })),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      guard.canActivate(createContext({ 'x-cron-secret': 'super-secret' })),
    ).resolves.toBe(true);

    await expect(
      guard.canActivate(
        createContext({ authorization: 'Bearer super-secret' }),
      ),
    ).resolves.toBe(true);
  });

  it('allows platform-admin JWT and rejects non-admin JWT', async () => {
    const { guard, platformAccess } = setup(undefined);

    await expect(
      guard.canActivate(createContext({ authorization: 'Bearer a.b.c' })),
    ).resolves.toBe(true);

    platformAccess.isPlatformAdmin.mockResolvedValueOnce(false);
    await expect(
      guard.canActivate(createContext({ authorization: 'Bearer a.b.c' })),
    ).rejects.toThrow(ForbiddenException);
  });
});
