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

const REMOVED_ROUTE_PREFIXES = ['/pos', '/lodge', '/dormitory'];
const PROPERTY_REMOVED_ROUTE_FALLBACK = '/businesses';

function isRemovedAppPath(pathname: string): boolean {
  return REMOVED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * property-web no longer hosts /pos, /lodge or /dormitory (POS and PMS live in
 * apps/pos-web and apps/pms-web). Treat those paths as disabled here so guards
 * do not consider them reachable.
 */
export function isRouteEnabled(
  profile: UserProfile | null | undefined,
  pathname: string,
): boolean {
  if (isRemovedAppPath(pathname)) return false;
  return isSharedRouteEnabled(profile, pathname);
}

/**
 * Shared landing logic can return /pos, /lodge or /dormitory for standalone
 * workspaces. In property-web those apps are separate, so land on the local
 * businesses page instead of a redirect loop or 404.
 */
export function getDefaultLandingRoute(
  profile?: UserProfile | null,
): string {
  const route = getSharedDefaultLandingRoute(profile);
  if (isRemovedAppPath(route)) return PROPERTY_REMOVED_ROUTE_FALLBACK;
  return route;
}
