import type { UserProfile } from '@nexestate/api-client';

export {
  type AccessTarget,
  isOwnerProfile,
  isModuleEnabled,
  hasModuleAccess,
  canViewBusinessesNav,
  hasBusinessManageAccess,
  getAllowedScopeIds,
  canInviteTeamMembers,
  isRouteEnabled,
  MODULE_CATALOG,
  ONBOARDING_PRESETS,
  ROLE_LABELS,
  INVITE_TEMPLATE_META,
  isPosRouteEnabled,
} from '@nexestate/auth';

/** POS-only landing: the standalone counter is the default home. */
export function getDefaultLandingRoute(
  _profile?: UserProfile | null,
): string {
  void _profile;
  return '/pos';
}
