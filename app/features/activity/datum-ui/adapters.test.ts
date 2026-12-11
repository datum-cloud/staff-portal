import { staffActivityLinkResolver, toActivityCurrentUser, unwrapProxyFetch } from './adapters';
import type { Activity, ActivityLinkTarget } from '@datum-cloud/datum-ui/activity';
import { afterEach, describe, expect, it, vi } from 'vitest';

function stubFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('unwrapProxyFetch', () => {
  it('returns the API body from a success envelope', async () => {
    stubFetch(
      json({ requestId: 'r1', code: 'API_REQUEST_SUCCESS', data: { items: [1] }, path: '/x' })
    );
    const res = await unwrapProxyFetch('/api/internal/x');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [1] });
  });

  it('turns an error envelope into { message } and keeps the status', async () => {
    stubFetch(json({ requestId: 'r1', code: 'FORBIDDEN', error: 'Not allowed' }, 403));
    const res = await unwrapProxyFetch('/api/internal/x');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: 'Not allowed' });
  });

  it('passes a watch stream through untouched', async () => {
    const stream = new Response('{"type":"ADDED"}\n', {
      headers: { 'content-type': 'application/json;stream=watch' },
    });
    stubFetch(stream);
    const res = await unwrapProxyFetch('/api/internal/x?watch=true');
    expect(res).toBe(stream);
  });

  it('does not read an open watch labelled plain application/json', async () => {
    // A body that never ends: reading it would hang the test.
    const body = new ReadableStream<Uint8Array>({ start() {} });
    const stream = new Response(body, { headers: { 'content-type': 'application/json' } });
    stubFetch(stream);
    const res = await unwrapProxyFetch('/api/internal/x?watch=true&resourceVersion=1');
    expect(res).toBe(stream);
    expect(res.bodyUsed).toBe(false);
  });

  it('passes JSON that is not an envelope through untouched', async () => {
    const plain = json({ kind: 'Status' });
    stubFetch(plain);
    expect(await unwrapProxyFetch('/api/internal/x')).toBe(plain);
  });

  it('forwards the request init', async () => {
    const fetchMock = stubFetch(json({ code: 'OK', data: {} }));
    const init = { method: 'POST', body: '{}' };
    await unwrapProxyFetch('/api/internal/x', init);
    expect(fetchMock).toHaveBeenCalledWith('/api/internal/x', init);
  });
});

function target(
  resource: ActivityLinkTarget['resource'],
  tenant?: { type: string; name: string }
): ActivityLinkTarget {
  return { resource, activity: { spec: { tenant } } as unknown as Activity };
}

describe('staffActivityLinkResolver', () => {
  it('opens an iam User on its customer page', () => {
    expect(
      staffActivityLinkResolver(target({ kind: 'User', apiGroup: 'iam.miloapis.com', name: '123' }))
    ).toEqual({ href: '/customers/users/123' });
  });

  it('resolves a project resource within the row’s tenant', () => {
    expect(
      staffActivityLinkResolver(
        target(
          { kind: 'HTTPProxy', apiGroup: 'networking.datumapis.com', name: 'web' },
          { type: 'project', name: 'p1' }
        )
      )
    ).toEqual({ href: '/customers/projects/p1/albs/web' });
  });

  it('leaves unknown kinds and rows without a tenant as plain text', () => {
    expect(
      staffActivityLinkResolver(
        target(
          { kind: 'Workload', apiGroup: 'compute.datumapis.com', name: 'w' },
          {
            type: 'project',
            name: 'p1',
          }
        )
      )
    ).toBeNull();
    expect(staffActivityLinkResolver(target({ kind: 'HTTPProxy', name: 'web' }))).toBeNull();
  });
});

describe('toActivityCurrentUser', () => {
  it('uses the iam User name as uid and the spec email', () => {
    expect(
      toActivityCurrentUser({ metadata: { name: '42' }, spec: { email: 'a@example.com' } } as never)
    ).toEqual({ uid: '42', email: 'a@example.com' });
  });

  it('returns undefined without a user', () => {
    expect(toActivityCurrentUser(null)).toBeUndefined();
  });
});
