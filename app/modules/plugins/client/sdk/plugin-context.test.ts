import { toPluginProjectContext, toPluginViewer } from './plugin-context';
import { pluginBasePath } from './plugin-mount';
import { toQuotaVerdict } from './plugin-quota';
import { describe, expect, it } from 'vitest';

describe('toPluginViewer', () => {
  it('uses the full name, then the email, then the user name', () => {
    expect(
      toPluginViewer({
        metadata: { name: 'u1' },
        spec: { email: 'a@b.c', givenName: 'Ada', familyName: 'Lovelace' },
      })
    ).toEqual({ name: 'u1', email: 'a@b.c', displayName: 'Ada Lovelace' });
    expect(toPluginViewer({ metadata: { name: 'u1' }, spec: { email: 'a@b.c' } })).toEqual({
      name: 'u1',
      email: 'a@b.c',
      displayName: 'a@b.c',
    });
    expect(toPluginViewer({ metadata: { name: 'u1' } })).toEqual({
      name: 'u1',
      displayName: 'u1',
    });
  });

  it('is undefined without a User record (Cypress)', () => {
    expect(toPluginViewer(null)).toBeUndefined();
  });
});

describe('toPluginProjectContext', () => {
  const layout = {
    project: {
      metadata: { name: 'p1', annotations: { 'kubernetes.io/description': 'Project One' } },
    },
    organization: {
      metadata: { name: 'o1', annotations: { 'kubernetes.io/display-name': 'Org One' } },
    },
  };

  it('has no project outside a project mount', () => {
    expect(toPluginProjectContext(undefined, layout)).toEqual({
      project: undefined,
      org: undefined,
      isLoading: false,
      error: null,
    });
  });

  it('adds display names and the organization from the project layout', () => {
    expect(toPluginProjectContext('p1', layout)).toEqual({
      project: { name: 'p1', displayName: 'Project One' },
      org: { name: 'o1', displayName: 'Org One' },
      isLoading: false,
      error: null,
    });
  });

  it('ignores layout data for another project', () => {
    expect(toPluginProjectContext('p2', layout).project).toEqual({ name: 'p2' });
    expect(toPluginProjectContext('p2', layout).org).toBeUndefined();
  });
});

describe('pluginBasePath', () => {
  it.each([
    ['/plugins/metal', '/plugins/metal'],
    ['/plugins/metal/servers/srv2', '/plugins/metal'],
    ['/customers/projects/p1/plugins/metal/m1', '/customers/projects/p1/plugins/metal'],
    ['/admin/service-catalog/s/plugins/metal/x', '/admin/service-catalog/s/plugins/metal'],
  ])('%s → %s', (pathname, expected) => {
    expect(pluginBasePath(pathname, 'metal')).toBe(expected);
  });

  it('does not match a longer slug', () => {
    expect(pluginBasePath('/plugins/metal-extra/x', 'metal')).toBe('/plugins/metal');
    expect(pluginBasePath('/admin/service-catalog/s', 'metal', '/fallback')).toBe('/fallback');
  });
});

describe('toQuotaVerdict', () => {
  const bucket = (available: number) => ({
    spec: { resourceType: 'fleet.datumapis.com/machines' },
    status: { limit: 4, allocated: 4 - available, available },
  });

  it('is loading, then unknown on error or with no bucket', () => {
    expect(toQuotaVerdict({ resourceType: 'x', isLoading: true, isError: false })).toMatchObject({
      isLoading: true,
      denied: false,
    });
    expect(
      toQuotaVerdict({ resourceType: 'x', buckets: [], isLoading: false, isError: false })
    ).toEqual({ isLoading: false, isUnknown: true, denied: false });
    expect(toQuotaVerdict({ resourceType: 'x', isLoading: false, isError: true }).isUnknown).toBe(
      true
    );
  });

  it('denies only when the bucket has nothing available', () => {
    const args = { resourceType: 'fleet.datumapis.com/machines', isLoading: false, isError: false };
    expect(toQuotaVerdict({ ...args, buckets: [bucket(1)] })).toEqual({
      isLoading: false,
      isUnknown: false,
      denied: false,
      limit: 4,
      allocated: 3,
      available: 1,
    });
    const denied = toQuotaVerdict({ ...args, buckets: [bucket(0)] });
    expect(denied.denied).toBe(true);
    expect(denied.deniedReason).toMatch(/4\/4/);
  });
});
