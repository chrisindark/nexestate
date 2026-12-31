import type { UserProfile } from '@nexestate/api-client';
import {
  getDefaultLandingRoute as getSharedDefaultLandingRoute,
  isRouteEnabled as isSharedRouteEnabled,
} from '@nexestate/auth';

export {
  type AccessTarget,
  isOwnerProfile,
  isModuleEnabled,
  hasModuleAccess,
  canViewBusinessesNav,
  hasBusinessManageAccess,
  getAllowedScopeIds,
  canInviteTeamMembers,
  isPmsRouteEnabled,
  MODULE_CATALOG,
  ONBOARDING_PRESETS,
  ROLE_LABELS,
  INVITE_TEMPLATE_META,
} from '@nexestate/auth';

const REMOVED_POS_PREFIX = '/pos';
const PROPERTY_POS_FALLBACK_ROUTE = '/businesses';

function isRemovedPosPath(pathname: string): boolean {
  return (
    pathname === REMOVED_POS_PREFIX ||
    pathname.startsWith(`${REMOVED_POS_PREFIX}/`)
  );
}

/**
 * property-web no longer hosts /pos (POS lives in apps/pos-web). Treat those
 * paths as disabled here so guards do not consider them reachable.
 */
export function isRouteEnabled(
  profile: UserProfile | null | undefined,
  pathname: string,
): boolean {
  if (isRemovedPosPath(pathname)) return false;
  return isSharedRouteEnabled(profile, pathname);
}

/**
 * Shared landing logic can return /pos for POS-only or POS-only-fallback
 * workspaces. In property-web POS is a separate app, so land on the local
 * businesses page (POS management entry point) instead of a 404.
 */
export function getDefaultLandingRoute(
  profile?: UserProfile | null,
): string {
  const route = getSharedDefaultLandingRoute(profile);
  if (isRemovedPosPath(route)) return PROPERTY_POS_FALLBACK_ROUTE;
  return route;
}
