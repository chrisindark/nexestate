import { ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import { ALL_APP_MODULES } from '../common/types.js';
import {
  assertAnyEntityScope,
  getAllowedScopeIds,
  hasScopeAccess,
  isModuleEnabledForUser,
  isOrganizationOwner,
  normalizeEnabledModules,
} from './access-control.util.js';
import type { AuthenticatedUser } from './auth.types.js';
import { ModuleAccessGuard } from './module-access.guard.js';

describe('Access Control & ModuleAccessGuard (Milestone A)', () => {
  const ownerUser: AuthenticatedUser = {
    userId: 'user-owner',
    organizationId: 'org-1',
    email: 'owner@nexestate.in',
    fullName: 'Owner',
    role: 'authenticated',
    memberRole: 'owner',
    isPrimaryOwner: true,
    enabledModules: ['pos', 'finance'],
    scopes: [],
  };

  const cafeCashier: AuthenticatedUser = {
    userId: 'user-cashier',
    organizationId: 'org-1',
    email: 'cashier@nexestate.in',
    fullName: 'Cashier',
    role: 'authenticated',
    memberRole: 'staff',
    isPrimaryOwner: false,
    enabledModules: ['properties', 'businesses', 'pos', 'finance'],
    scopes: [
      {
        id: 'sc-1',
        module: 'pos',
        scopeType: 'business',
        scopeId: 'biz-cafe',
        accessLevel: 'operate',
      },
    ],
  };

  it('normalizes enabled modules safely', () => {
    expect(normalizeEnabledModules(null)).toEqual(ALL_APP_MODULES);
    expect(normalizeEnabledModules(['pos', 'unknown_mod', 'finance'])).toEqual([
      'pos',
      'finance',
    ]);
    expect(normalizeEnabledModules(['hotel', 'finance'])).toEqual([
      'hotel',
      'finance',
    ]);
  });

  it('includes hotel in ALL_APP_MODULES', () => {
    expect(ALL_APP_MODULES).toContain('hotel');
  });

  it('enforces module enablement and scope levels accurately', () => {
    expect(isOrganizationOwner(ownerUser)).toBe(true);
    expect(isOrganizationOwner(cafeCashier)).toBe(false);

    expect(isModuleEnabledForUser(ownerUser, 'pos')).toBe(true);
    expect(isModuleEnabledForUser(ownerUser, 'lodge')).toBe(false);

    // Owner has full scope on enabled modules
    expect(
      hasScopeAccess(ownerUser, 'pos', 'manage', { businessId: 'biz-other' }),
    ).toBe(true);

    // Cafe cashier: allowed read/operate on biz-cafe POS, denied manage, denied other business & properties
    expect(
      hasScopeAccess(cafeCashier, 'pos', 'read', { businessId: 'biz-cafe' }),
    ).toBe(true);
    expect(
      hasScopeAccess(cafeCashier, 'pos', 'operate', { businessId: 'biz-cafe' }),
    ).toBe(true);
    expect(
      hasScopeAccess(cafeCashier, 'pos', 'manage', { businessId: 'biz-cafe' }),
    ).toBe(false);
    expect(
      hasScopeAccess(cafeCashier, 'pos', 'operate', {
        businessId: 'biz-other',
      }),
    ).toBe(false);
    expect(hasScopeAccess(cafeCashier, 'properties', 'read')).toBe(false);

    expect(getAllowedScopeIds(ownerUser, 'pos', 'business')).toBe('all');
    expect(getAllowedScopeIds(cafeCashier, 'pos', 'business')).toEqual([
      'biz-cafe',
    ]);
    expect(getAllowedScopeIds(cafeCashier, 'finance', 'business')).toEqual([]);
  });

  it('assertAnyEntityScope allows any in-scope entity but protects unassigned records', () => {
    expect(() =>
      assertAnyEntityScope(
        ownerUser,
        'lodge',
        'operate',
        [{ businessId: 'biz-other' }],
        'guest',
      ),
    ).not.toThrow();
    expect(() =>
      assertAnyEntityScope(
        cafeCashier,
        'pos',
        'operate',
        [{ businessId: 'biz-other' }, { propertyId: 'prop-unknown' }],
        'guest',
      ),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertAnyEntityScope(cafeCashier, 'pos', 'operate', [], 'guest'),
    ).toThrow(ForbiddenException);
    expect(() =>
      assertAnyEntityScope(
        cafeCashier,
        'pos',
        'operate',
        [{ businessId: 'biz-cafe' }],
        'guest',
      ),
    ).not.toThrow();
  });

  it('ModuleAccessGuard blocks disabled modules and unauthorized scopes with 403', () => {
    const reflector = new Reflector();
    const guard = new ModuleAccessGuard(reflector);

    const runWithMeta = (
      user: AuthenticatedUser | undefined,
      meta: {
        isPublic?: boolean;
        module?: string;
        access?: { module: string; level: string };
      },
    ) => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === 'isPublic') return Boolean(meta.isPublic);
        if (key === 'requiredAccess') return meta.access;
        if (key === 'requiredModule') return meta.module;
        return undefined;
      });
      const ctx = {
        getHandler: () => ({}),
        getClass: () => ({}),
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
      } as never;
      return guard.canActivate(ctx);
    };

    expect(runWithMeta(ownerUser, { module: 'pos' })).toBe(true);
    expect(() => runWithMeta(ownerUser, { module: 'lodge' })).toThrow(
      ForbiddenException,
    );
    expect(
      runWithMeta(cafeCashier, { access: { module: 'pos', level: 'operate' } }),
    ).toBe(true);
    expect(() =>
      runWithMeta(cafeCashier, { access: { module: 'pos', level: 'manage' } }),
    ).toThrow(ForbiddenException);

    // Hotel module: denied when omitted from enabledModules, allowed when enabled.
    expect(() => runWithMeta(ownerUser, { module: 'hotel' })).toThrow(
      ForbiddenException,
    );
    const hotelOwner: AuthenticatedUser = {
      ...ownerUser,
      enabledModules: ['hotel', 'finance'],
    };
    expect(runWithMeta(hotelOwner, { module: 'hotel' })).toBe(true);
  });
});
