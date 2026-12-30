import { datumGet, datumPost } from './api-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockImplementation(async () => Response.json({ ok: true }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

const requests: Array<[string, (path: string) => Promise<any>]> = [
  ['datumGet', (path) => datumGet(path, 'token')],
  ['datumPost', (path) => datumPost(path, {}, 'token')],
];

describe.each(requests)('%s', (_name, request) => {
  it.each([
    '/apis/a/users/..',
    '/apis/a/../b',
    '/apis/a/%2e%2e/b',
    '/apis/a/x%2F..%2Fb',
    '/apis/a/%zz',
    '/apis/a/..#x',
    '/apis/a/.\t./b',
  ])('does not send %s', async (path) => {
    expect(await request(path)).toEqual({ error: 'Invalid API path' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends an ordinary path, with anything in its query', async () => {
    expect(await request('/apis/a/users/acme-1.x?fieldSelector=spec.name%3Da%2F..')).toEqual({
      ok: true,
    });
  });
});
