import { SetMetadata } from '@nestjs/common';

export const REQUIRED_FEATURE_FLAG_KEY = 'requiredFeatureFlag';

/**
 * Requires a global feature flag to evaluate to enabled for the active
 * organization (respecting kill switch, per-org override, and rollout %).
 */
export const RequiresFlag = (flagKey: string) =>
  SetMetadata(REQUIRED_FEATURE_FLAG_KEY, flagKey);
