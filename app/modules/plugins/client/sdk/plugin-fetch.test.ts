import {
  createScopedFetch,
  isWatchPath,
  joinApiPath,
  scopedApiBase,
  unwrapProxyResponse,
} from './plugin-fetch';
import { describe, expect, it, vi } from 'vitest';

const envelope = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('scopedApiBase', () => {
  it('reaches the platform API when no project is named', () => {
    expect(scopedApiBase()).toBe('/api/internal');
  });

  it("reaches a project's control plane through the internal proxy", () => {
    expect(scopedApiBase('p 1')).toBe(
      '/api/internal/apis/resourcemanager.miloapis.com/v1alpha1/projects/p%201/control-plane'
    );
  });
});

describe('joinApiPath', () => {
  it('adds a missing leading slash', () => {
    expect(joinApiPath('/api/internal', 'apis/x')).toBe('/api/internal/apis/x');
    expect(joinApiPath('/api/internal', '/apis/x')).toBe('/api/internal/apis/x');
  });
});

describe('isWatchPath', () => {
  it.each([
    ['/apis/x?watch=true', true],
    ['/apis/x?watch=1', true],
    ['/apis/x?watch=false', false],
    ['/apis/x?watch=0', false],
    ['/apis/x', false],
    ['/apis/x?limit=1', false],
  ])('%s → %s', (path, expected) => {
    expect(isWatchPath(path)).toBe(expected);
  });
});

describe('unwrapProxyResponse', () => {
  it('returns the upstream object on success, with the request ID as a header', async () => {
    const res = await unwrapProxyResponse(
      envelope({ requestId: 'r1', code: 'API_REQUEST_SUCCESS', data: { kind: 'List', items: [] } })
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Request-Id')).toBe('r1');
    expect(await res.json()).toEqual({ kind: 'List', items: [] });
  });

  it.each(['line 1\n"line 2"\n', ''])('returns a text body as it is: %j', async (data) => {
    const res = await unwrapProxyResponse(
      envelope({ requestId: 'r1', code: 'API_REQUEST_SUCCESS', data })
    );
    expect(await res.text()).toBe(data);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('X-Request-Id')).toBe('r1');
  });

  it('turns a proxy error into a Kubernetes Status with the same status code', async () => {
    const res = await unwrapProxyResponse(
      envelope(
        { requestId: 'r2', code: 'API_REQUEST_FAILED', error: 'forbidden: nope', path: 'x' },
        403
      )
    );
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      kind: 'Status',
      apiVersion: 'v1',
      metadata: {},
      status: 'Failure',
      message: 'forbidden: nope',
      reason: 'API_REQUEST_FAILED',
      code: 403,
    });
  });

  it('passes a body that is not an envelope through unchanged', async () => {
    const res = await unwrapProxyResponse(
      new Response('<html>bad gateway</html>', { status: 502 })
    );
    expect(res.status).toBe(502);
    expect(await res.text()).toBe('<html>bad gateway</html>');
  });

  it('keeps a body-less status', async () => {
    const res = await unwrapProxyResponse(new Response(null, { status: 204 }));
    expect(res.status).toBe(204);
  });
});

describe('createScopedFetch', () => {
  it('prefixes the base, sends the session cookie, and unwraps the envelope', async () => {
    const fetchImpl = vi.fn(async () =>
      envelope({ requestId: 'r', code: 'API_REQUEST_SUCCESS', data: { ok: true } })
    );
    const res = await createScopedFetch(scopedApiBase('p1'), fetchImpl)('/apis/a/v1/things', {
      method: 'POST',
    });
    expect(await res.json()).toEqual({ ok: true });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      '/api/internal/apis/resourcemanager.miloapis.com/v1alpha1/projects/p1/control-plane/apis/a/v1/things'
    );
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('Accept')).toBe('application/json');
  });

  it('returns a watch stream as is', async () => {
    const stream = new Response('{"type":"ADDED","object":{}}\n');
    const fetchImpl = vi.fn(async () => stream);
    const res = await createScopedFetch(scopedApiBase(), fetchImpl)('/apis/a/v1/things?watch=true');
    expect(res).toBe(stream);
  });
});
