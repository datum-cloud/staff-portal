import { isSdkCompatible } from './sdk-range';
import { describe, expect, it } from 'vitest';

describe('isSdkCompatible', () => {
  it.each(['^1.0.0', '^1.1.0', '^1.2.0'])('accepts %s', (range) => {
    expect(isSdkCompatible(range)).toBe(true);
  });

  it.each(['^1.3.0', '^2.0.0'])('refuses %s', (range) => {
    expect(isSdkCompatible(range)).toBe(false);
  });
});
