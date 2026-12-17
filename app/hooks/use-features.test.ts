import { isFeatureEnabled } from './use-features';
import { describe, expect, it } from 'vitest';

describe('isFeatureEnabled', () => {
  it('treats something with no feature as always on', () => {
    expect(isFeatureEnabled(undefined, undefined)).toBe(true);
    expect(isFeatureEnabled({}, undefined)).toBe(true);
  });

  it('turns feedback on only when the deployment says so', () => {
    expect(isFeatureEnabled({ FEEDBACK_ENABLED: true }, 'feedback')).toBe(true);
    expect(isFeatureEnabled({ FEEDBACK_ENABLED: false }, 'feedback')).toBe(false);
    expect(isFeatureEnabled({}, 'feedback')).toBe(false);
  });

  it('keeps feedback off before the root loader has answered', () => {
    expect(isFeatureEnabled(undefined, 'feedback')).toBe(false);
  });
});
