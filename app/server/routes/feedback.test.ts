import { feedbackRoutes, feedbackUploadsUrl } from './feedback';
import { secureHeadersMiddleware } from '@/server/middleware/secure-headers';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({
  API_URL: 'https://api.staging.env.datum.net',
  FEEDBACK_UPLOADS_URL: undefined as string | undefined,
  VERSION: 'test',
  isDebug: false,
}));
vi.mock('@/utils/config/env.server', () => ({ env: mockEnv }));
vi.mock('@/server/middleware', () => ({
  // Signed-in staff: the route reads the token through `getToken`.
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => 'staff-token',
}));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn(), logApiSuccess: vi.fn() }));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log };
});

const app = new Hono();
app.use(requestId({ generator: () => 'req-1' }));
app.route('/api/feedback', feedbackRoutes);

const download = (name = 'sub-ctvw2', ref = 'att-7140f8a3') =>
  app.fetch(new Request(`http://localhost/api/feedback/submissions/${name}/attachments/${ref}`));

describe('feedbackUploadsUrl', () => {
  it('sits beside the API unless told otherwise', () => {
    expect(feedbackUploadsUrl('https://api.staging.env.datum.net', undefined)).toBe(
      'https://feedback-uploads.staging.env.datum.net'
    );
    expect(feedbackUploadsUrl('https://api.datum.net/', undefined)).toBe(
      'https://feedback-uploads.datum.net'
    );
    expect(feedbackUploadsUrl('https://api.datum.net', 'http://uploads.test:8080/')).toBe(
      'http://uploads.test:8080'
    );
  });

  it('is unknown when the API host gives no hint', () => {
    expect(feedbackUploadsUrl('http://localhost:8080', undefined)).toBeUndefined();
  });
});

describe("attachment download behind the portal's security headers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the sandbox policy, not the page policy, and still gets the other headers', async () => {
    // As in entry.ts: the middleware in front of every route. It sets its
    // headers after the handler has answered.
    const portal = new Hono();
    portal.use(requestId({ generator: () => 'req-1' }));
    portal.use('*', secureHeadersMiddleware());
    portal.route('/api/feedback', feedbackRoutes);
    portal.get('/page', (c) => c.text('a page'));
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('boom', { status: 200, headers: { 'content-type': 'text/plain' } })
        )
    );

    const file = await portal.fetch(
      new Request('http://localhost/api/feedback/submissions/sub-ctvw2/attachments/att-1')
    );

    expect(file.status).toBe(200);
    expect(file.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    expect(file.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(file.headers.get('referrer-policy')).toBe('same-origin');

    // Everything else still gets the page policy.
    const page = await portal.fetch(new Request('http://localhost/page'));
    expect(page.headers.get('content-security-policy')).toContain("default-src 'self'");
  });
});

describe('attachment download', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.API_URL = 'https://api.staging.env.datum.net';
    mockEnv.FEEDBACK_UPLOADS_URL = undefined;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('fetches the file from feedback-uploads as the staff member and sends it as a download', async () => {
    const upstream = vi.fn().mockResolvedValue(
      new Response('boom\n', {
        status: 200,
        headers: {
          'content-type': 'text/plain',
          'content-disposition': 'attachment; filename=gateway-error.log',
          'content-length': '5',
        },
      })
    );
    vi.stubGlobal('fetch', upstream);

    const res = await download();

    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0];
    expect(url).toBe(
      'https://feedback-uploads.staging.env.datum.net/submissions/sub-ctvw2/attachments/att-7140f8a3'
    );
    expect(init.headers).toEqual({ Authorization: 'Bearer staff-token' });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('boom\n');
    expect(res.headers.get('content-type')).toBe('text/plain');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename=gateway-error.log');
    expect(res.headers.get('content-length')).toBe('5');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
  });

  it('never serves a file inline, whatever the upstream says', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('<script>alert(1)</script>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'content-disposition': 'inline' },
        })
      )
    );

    const res = await download();

    expect(res.headers.get('content-disposition')).toBe('attachment');
  });

  it('refuses names that would change the upstream path, without calling it', async () => {
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);

    for (const [name, ref] of [
      ['sub-ctvw2', '..%2F..%2Fhealthz'],
      ['-sub', 'att-1'],
      ['Sub_1', 'att-1'],
      ['sub-ctvw2', 'att.1'],
    ]) {
      const res = await download(name, ref);
      expect(res.status, `${name}/${ref}`).toBe(400);
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('says so when the file is missing or the staff member may not read it', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 404 })));
    expect((await download()).status).toBe(404);

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('no', { status: 403 })));
    const forbidden = await download();
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ requestId: 'req-1', code: 'FORBIDDEN' });
  });

  it('answers 503 when it cannot tell where feedback-uploads is', async () => {
    mockEnv.API_URL = 'http://localhost:8080';
    const upstream = vi.fn();
    vi.stubGlobal('fetch', upstream);

    const res = await download();

    expect(res.status).toBe(503);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('hides an upstream failure behind the generic message', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('connect ECONNREFUSED 10.12.0.5:8443'))
    );

    const res = await download();

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toMatchObject({ requestId: 'req-1', error: SERVER_ERROR_MESSAGE });
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });
});
