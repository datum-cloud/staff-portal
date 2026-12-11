import { upstreamUserAgent } from './user-agent.server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ VERSION: '1.42.0' }));

vi.mock('@/utils/config/env.server', () => ({ env }));

const BROWSER =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

beforeEach(() => {
  env.VERSION = '1.42.0';
});

describe('upstreamUserAgent', () => {
  it("puts the portal before the browser's User-Agent, which is kept unchanged", () => {
    expect(upstreamUserAgent(BROWSER)).toBe(`datum-staff-portal/1.42.0 ${BROWSER}`);
  });

  it.each([undefined, null, '', '   '])('names only the portal when the browser sent %j', (ua) => {
    expect(upstreamUserAgent(ua)).toBe('datum-staff-portal/1.42.0');
  });

  it('never prefixes twice', () => {
    const once = upstreamUserAgent(BROWSER);

    expect(upstreamUserAgent(once)).toBe(once);
    expect(upstreamUserAgent('datum-staff-portal/0.9.0')).toBe('datum-staff-portal/0.9.0');
  });

  it('prefixes a User-Agent that only mentions the portal later on', () => {
    expect(upstreamUserAgent('curl/8.7.1 datum-staff-portal/1.0.0')).toBe(
      'datum-staff-portal/1.42.0 curl/8.7.1 datum-staff-portal/1.0.0'
    );
  });

  it.each([
    ['v1.42.0-rc.1+build.7', 'v1.42.0-rc.1+build.7'],
    ['main-3f2e1d4', 'main-3f2e1d4'],
    ['feat/user agent (test)', 'featuseragenttest'],
    [' 1.42.0\n', '1.42.0'],
    ['', 'dev'],
    ['///', 'dev'],
  ])('reduces version %j to %j', (version, expected) => {
    env.VERSION = version;

    expect(upstreamUserAgent()).toBe(`datum-staff-portal/${expected}`);
    expect(upstreamUserAgent(BROWSER)).toBe(`datum-staff-portal/${expected} ${BROWSER}`);
  });
});
