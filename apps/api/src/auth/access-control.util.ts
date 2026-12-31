import { ForbiddenException } from '@nestjs/common';
import {
  ALL_APP_MODULES,
  type AccessLevel,
  type AppModuleKey,
  type MemberScope,
  type ScopeType,
} from '../common/types.js';
import type { AuthenticatedUser } from './auth.types.js';

const ACCESS_RANK: Record<AccessLevel, number> = {
  read: 1,
  operate: 2,
  manage: 3,
};

const VALID_MODULES = new Set<string>(ALL_APP_MODULES);

export function normalizeEnabledModules(raw: unknown): AppModuleKey[] {
  if (!Array.isArray(raw)) {
    return [...ALL_APP_MODULES];
  }
  const filtered = raw.filter(
    (item): item is AppModuleKey =>
      typeof item === 'string' && VALID_MODULES.has(item),
  );
  return filtered;
}

export function isModuleEnabledForUser(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
): boolean {
  if (!user?.enabledModules) {
    return true;
  }
  return user.enabledModules.includes(module);
}

export function isOrganizationOwner(
  user: AuthenticatedUser | undefined,
): boolean {
  if (!user?.memberRole) {
    // Legacy/dev auth-disabled calls operate as org owner.
    return true;
  }
  return user.memberRole === 'owner';
}

export function hasScopeAccess(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
  requiredLevel: AccessLevel = 'read',
  target?: { businessId?: string | null; propertyId?: string | null },
): boolean {
  if (!user?.memberRole) {
    return true;
  }
  if (user.memberRole === 'owner') {
    return true;
  }

  const scopes: MemberScope[] = user.scopes ?? [];
  const neededRank = ACCESS_RANK[requiredLevel];

  return scopes.some((scope) => {
    if (scope.module !== module) return false;
    if (ACCESS_RANK[scope.accessLevel] < neededRank) return false;

    if (scope.scopeType === 'organization') {
      return true;
    }

    if (!target || (!target.businessId && !target.propertyId)) {
      // List / module-entry routes: allow if member has any matching scope for this module
      // and filter individual items via getAllowedScopeIds().
      return true;
    }

    if (scope.scopeType === 'business' && target.businessId) {
      return scope.scopeId === target.businessId;
    }
    if (scope.scopeType === 'property' && target.propertyId) {
      return scope.scopeId === target.propertyId;
    }
    return false;
  });
}

export function getAllowedScopeIds(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
  scopeType: Exclude<ScopeType, 'organization'>,
  minLevel: AccessLevel = 'read',
): 'all' | string[] {
  if (!user?.memberRole || user.memberRole === 'owner') {
    return 'all';
  }

  const scopes = user.scopes ?? [];
  const neededRank = ACCESS_RANK[minLevel];
  const matching = scopes.filter(
    (s) => s.module === module && ACCESS_RANK[s.accessLevel] >= neededRank,
  );

  if (matching.some((s) => s.scopeType === 'organization')) {
    return 'all';
  }

  const ids = matching
    .filter((s) => s.scopeType === scopeType && typeof s.scopeId === 'string')
    .map((s) => s.scopeId as string);

  return Array.from(new Set(ids));
}

export function assertEntityScope(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
  requiredLevel: AccessLevel,
  target: { businessId?: string | null; propertyId?: string | null },
): void {
  if (!hasScopeAccess(user, module, requiredLevel, target)) {
    throw new ForbiddenException(
      `You do not have '${requiredLevel}' access for this ${target.businessId ? 'business' : 'property'} in '${module}'.`,
    );
  }
}

/**
 * A record (guest, resident, tenant, ...) can be linked to several entities.
 * Allow access when any of its entities is in scope; an unlinked record stays
 * organization-scoped, so reads and writes agree on who may touch it.
 */
export function assertAnyEntityScope(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
  requiredLevel: AccessLevel,
  targets: Array<{ businessId?: string | null; propertyId?: string | null }>,
  label: string,
): void {
  if (!user?.memberRole || user.memberRole === 'owner') return;
  const linked = targets.filter((t) => t.businessId || t.propertyId);
  if (linked.length === 0) {
    throw new ForbiddenException(
      `Organization-wide '${requiredLevel}' access in '${module}' is required for this ${label}.`,
    );
  }
  if (linked.some((t) => hasScopeAccess(user, module, requiredLevel, t)))
    return;
  throw new ForbiddenException(
    `You do not have '${requiredLevel}' access for this ${label} in '${module}'.`,
  );
}

export function assertOrgScope(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
  requiredLevel: AccessLevel = 'read',
): void {
  if (!user?.memberRole || user.memberRole === 'owner') {
    return;
  }
  const scopes: MemberScope[] = user.scopes ?? [];
  const neededRank = ACCESS_RANK[requiredLevel];
  const ok = scopes.some(
    (s) =>
      s.module === module &&
      s.scopeType === 'organization' &&
      ACCESS_RANK[s.accessLevel] >= neededRank,
  );
  if (!ok) {
    throw new ForbiddenException(
      `Organization-wide '${requiredLevel}' access in '${module}' is required for this action.`,
    );
  }
}

export function getAnyBusinessAllowedIds(
  user: AuthenticatedUser | undefined,
): 'all' | string[] {
  if (!user?.memberRole || user.memberRole === 'owner') {
    return 'all';
  }
  const scopes = user.scopes ?? [];
  if (scopes.some((s) => s.scopeType === 'organization')) {
    return 'all';
  }
  const ids = scopes
    .filter((s) => s.scopeType === 'business' && typeof s.scopeId === 'string')
    .map((s) => s.scopeId as string);
  return Array.from(new Set(ids));
}

/** Modules whose data is business-facing; any one of them grants business-registry read access. */
export const BUSINESS_FACING_MODULES: AppModuleKey[] = [
  'businesses',
  'pos',
  'lodge',
  'dormitory',
  'hotel',
  'finance',
];

export function assertCanReadBusinesses(
  user: AuthenticatedUser | undefined,
): void {
  if (!user?.memberRole) return;
  const hasAny = BUSINESS_FACING_MODULES.some((mod) =>
    isModuleEnabledForUser(user, mod),
  );
  if (!hasAny) {
    throw new ForbiddenException(
      'Businesses access requires an active business-facing module.',
    );
  }
}

/**
 * Modules that may *manage* the business registry. Deliberately narrower
 * than BUSINESS_FACING_MODULES (read visibility): `finance` is read-only
 * for the registry, so a finance-only manager cannot create/edit/delete
 * businesses. Mirrored by hasBusinessManageAccess in @nexestate/auth.
 */
export const BUSINESS_MANAGE_MODULES: AppModuleKey[] = [
  'businesses',
  'pos',
  'lodge',
  'dormitory',
  'hotel',
];

/**
 * Standalone zero-property businesses (e.g. POS-only or Lodge-only workspaces)
 * must be creatable and editable (GSTIN, address, state) even when `businesses`
 * isn't separately toggled on in `enabledModules`.
 */
export function assertCanManageBusinesses(
  user: AuthenticatedUser | undefined,
  target?: { businessId?: string },
): void {
  if (!user?.memberRole) return;

  const enabledBusinessModules = BUSINESS_MANAGE_MODULES.filter((mod) =>
    isModuleEnabledForUser(user, mod),
  );
  if (enabledBusinessModules.length === 0) {
    throw new ForbiddenException(
      'Managing businesses requires an active business-facing module.',
    );
  }

  if (user.memberRole === 'owner') {
    return;
  }

  const scopes: MemberScope[] = user.scopes ?? [];
  const hasOrgManage = enabledBusinessModules.some((mod) =>
    scopes.some(
      (s) =>
        s.module === mod &&
        s.scopeType === 'organization' &&
        s.accessLevel === 'manage',
    ),
  );

  if (!target?.businessId) {
    if (!hasOrgManage) {
      throw new ForbiddenException(
        "Organization-wide 'manage' access in a business-facing module is required to register a business.",
      );
    }
    return;
  }

  const hasEntityManage = enabledBusinessModules.some((mod) =>
    hasScopeAccess(user, mod, 'manage', { businessId: target.businessId }),
  );
  if (!hasEntityManage) {
    throw new ForbiddenException(
      "You do not have 'manage' access for this business.",
    );
  }
}

/** Mirrors ModuleAccessGuard for code paths that call services directly, such as batched reads. */
export function assertModuleReadAccess(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
): void {
  if (!user) return;
  if (!isModuleEnabledForUser(user, module)) {
    throw new ForbiddenException(
      `The '${module}' module is not enabled for this workspace.`,
    );
  }
  if (!hasScopeAccess(user, module, 'read')) {
    throw new ForbiddenException(
      `You do not have 'read' permission for '${module}'.`,
    );
  }
}

export function getBusinessAndPropertyScope(
  user: AuthenticatedUser | undefined,
  module: AppModuleKey,
): { businessIds: 'all' | string[]; propertyIds: 'all' | string[] } {
  return {
    businessIds: getAllowedScopeIds(user, module, 'business', 'read'),
    propertyIds: getAllowedScopeIds(user, module, 'property', 'read'),
  };
}

export function filterByAllowedIds<T>(
  items: T[],
  getId: (item: T) => string | null | undefined,
  allowed: 'all' | string[],
): T[] {
  if (allowed === 'all') return items;
  const allowedSet = new Set(allowed);
  return items.filter((item) => {
    const id = getId(item);
    return Boolean(id && allowedSet.has(id));
  });
}
