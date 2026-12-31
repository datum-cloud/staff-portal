import { projectDomainStatusQuery } from './project.api';
import { readNetworkingDatumapisComV1AlphaNamespacedDomainStatus } from '@openapi/networking.datumapis.com/v1alpha';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/axios/axios.client', () => ({ PROXY_URL: '/api/internal' }));
vi.mock('@openapi/networking.datumapis.com/v1alpha', () => ({
  readNetworkingDatumapisComV1AlphaNamespacedDomainStatus: vi.fn(),
}));

const readStatus = vi.mocked(readNetworkingDatumapisComV1AlphaNamespacedDomainStatus);

// Like axios: a status that `validateStatus` turns down rejects, and the
// response interceptor would toast it.
const respond = (status: number, domain?: unknown) =>
  readStatus.mockImplementation((async (config: {
    validateStatus?: (status: number) => boolean;
  }) => {
    const isValid = config.validateStatus ?? ((s: number) => s >= 200 && s < 300);
    if (!isValid(status)) throw new Error(`Request failed with status code ${status}`);
    return { status, data: { data: domain } };
  }) as never);

beforeEach(() => vi.clearAllMocks());

describe('projectDomainStatusQuery', () => {
  it('returns the domain', async () => {
    const domain = { metadata: { name: 'example-com' } };
    respond(200, domain);

    await expect(projectDomainStatusQuery('p1', 'example-com', 'default')).resolves.toBe(domain);
  });

  it('returns null for a deleted domain instead of failing', async () => {
    respond(404, { kind: 'Status', code: 404 });

    await expect(projectDomainStatusQuery('p1', 'example-com', 'default')).resolves.toBeNull();
  });

  it.each([403, 500])('still fails on a %i', async (status) => {
    respond(status);

    await expect(projectDomainStatusQuery('p1', 'example-com', 'default')).rejects.toThrow(
      String(status)
    );
  });
});
