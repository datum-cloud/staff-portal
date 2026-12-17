import { type PublicEnv, useEnv } from './use-env';
import { useCallback } from 'react';

/**
 * A part of the portal that depends on a service some environments don't run.
 * A nav entry or breadcrumb option tagged with one is left out where it is off.
 */
export type PortalFeature = 'feedback';

export type FeatureCheck = (feature: PortalFeature | undefined) => boolean;

/** Whether `feature` is on in `env`. Something with no feature is always on. */
export function isFeatureEnabled(
  env: PublicEnv | undefined,
  feature: PortalFeature | undefined
): boolean {
  if (!feature) return true;
  if (feature === 'feedback') return !!env?.FEEDBACK_ENABLED;
  return false;
}

/** {@link isFeatureEnabled} for this deployment. */
export function useFeatureCheck(): FeatureCheck {
  const env = useEnv();
  return useCallback((feature) => isFeatureEnabled(env, feature), [env]);
}
