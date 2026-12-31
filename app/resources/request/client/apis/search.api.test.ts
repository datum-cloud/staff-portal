import {
  searchAllQuery,
  searchDnsZonesListQuery,
  searchDomainsListQuery,
  searchEdgesListQuery,
} from './search.api';
import { userSummariesOp } from '@/resources/gql/search.gql';
import { createSearchMiloapisComV1Alpha1ResourceSearchQuery } from '@openapi/search.miloapis.com/v1alpha1';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/axios/axios.client', () => ({ PROXY_URL: '/api/internal' }));
vi.mock('@/resources/gql/search.gql', () => ({ userSummariesOp: vi.fn() }));
vi.mock('@openapi/search.miloapis.com/v1alpha1', () => ({
  createSearchMiloapisComV1Alpha1ResourceSearchQuery: vi.fn(),
}));

const search = vi.mocked(createSearchMiloapisComV1Alpha1ResourceSearchQuery);
const summaries = vi.mocked(userSummariesOp);

const user = { apiVersion: 'iam.miloapis.com/v1alpha1', kind: 'User', metadata: { name: 'u1' } };

// The SDK resolves to the proxy envelope: `response.data.data` is the query.
const found = (resources: unknown[]) =>
  ({
    data: { data: { status: { results: resources.map((resource) => ({ resource })) } } },
  }) as never;

beforeEach(() => {
  vi.clearAllMocks();
  search.mockResolvedValue(found([user]));
  summaries.mockResolvedValue({
    userSummaries: [{ name: 'u1', email: 'u1@example.com', givenName: null, familyName: null }],
  } as never);
});

describe('searchAllQuery', () => {
  it('passes the signal to the search request and the user lookup', async () => {
    const { signal } = new AbortController();

    const results = await searchAllQuery('ana', signal);

    expect(search.mock.calls[0][0]).toMatchObject({ signal });
    expect(summaries).toHaveBeenCalledWith(['u1'], signal);
    expect(results.users[0].resource.spec).toMatchObject({ email: 'u1@example.com' });
  });

  it('skips the user lookup when the search was cancelled meanwhile', async () => {
    const controller = new AbortController();
    search.mockImplementation(async () => {
      controller.abort();
      return found([user]);
    });

    await expect(searchAllQuery('ana', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(summaries).not.toHaveBeenCalled();
  });

  it('rejects when the search is cancelled during the user lookup', async () => {
    const controller = new AbortController();
    summaries.mockImplementation(async () => {
      controller.abort();
      throw controller.signal.reason;
    });

    await expect(searchAllQuery('ana', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('still returns the results without enrichment when the lookup fails', async () => {
    summaries.mockRejectedValue(new Error('gateway down'));

    const results = await searchAllQuery('ana', new AbortController().signal);

    expect(results.users).toHaveLength(1);
    expect(results.users[0].resource.spec).toBeUndefined();
  });
});

describe('resource list searches', () => {
  const page = (cursor?: string) =>
    ({ data: { data: { status: { results: [], continue: cursor } } } }) as never;

  it.each([
    ['load balancers', searchEdgesListQuery],
    ['DNS zones', searchDnsZonesListQuery],
    ['domains', searchDomainsListQuery],
  ])('passes the signal to every page of %s', async (_name, searchList) => {
    const { signal } = new AbortController();
    search.mockResolvedValueOnce(page('next')).mockResolvedValueOnce(page());

    await searchList('ana', signal);

    expect(search.mock.calls.map(([options]) => options.signal)).toEqual([signal, signal]);
  });

  it('loads no more pages once cancelled', async () => {
    const controller = new AbortController();
    search.mockImplementation(async () => {
      controller.abort();
      return page('next');
    });

    await expect(searchEdgesListQuery('ana', controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(search).toHaveBeenCalledOnce();
  });
});
