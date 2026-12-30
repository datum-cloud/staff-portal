import { clearPlatformSnapshots, platformRoutes } from './platform';
import { clearAccessReviewCache } from '@/modules/auth/access-review.server';
import { http } from '@/modules/axios/axios.server';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { captureApiError, logger } from '@/utils/logger';
import { client } from '@openapi/shared/client.gen';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({ token: 'token' }));

vi.mock('@/utils/config/env.server', () => ({
  env: { API_URL: 'http://milo.test', VERSION: 'test', isDev: false, isDebug: false },
}));
vi.mock('@/server/middleware', () => ({
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => session.token,
}));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn(), logApiSuccess: vi.fn() }));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log };
});

// As in entry.server.tsx: the generated SDK uses the server axios instance.
client.setConfig({ axios: http });

/** Stands in for Milo's walks (audit-log queries, email lists) under the real interceptors. */
const milo = vi.fn<(config: InternalAxiosRequestConfig) => Promise<unknown>>();
/** Stands in for Milo's permission checks (`SelfSubjectAccessReview`). */
const review = vi.fn<(config: InternalAxiosRequestConfig) => Promise<unknown>>();
const isReview = (config: InternalAxiosRequestConfig) =>
  (config.url ?? '').endsWith('/selfsubjectaccessreviews');
http.defaults.adapter = (config) => (isReview(config) ? review(config) : milo(config)) as never;

const answer = (config: InternalAxiosRequestConfig, status: number, data: unknown) => {
  const response = { status, statusText: '', headers: {}, config, data };
  if (status < 400) return Promise.resolve(response);
  return Promise.reject(
    new AxiosError(
      `Request failed with status code ${status}`,
      String(status),
      config,
      null,
      response
    )
  );
};

const app = new Hono();
app.use(requestId({ generator: () => 'req-958' }));
app.route('/api/platform', platformRoutes);

const get = (path: string) => app.fetch(new Request(`http://localhost/api/platform${path}`));

/** Requests as another session. */
const getAs = (token: string, path: string) => {
  session.token = token;
  return get(path);
};

/** Milo's answer to a permission check. */
const allow = (allowed: boolean) => (config: InternalAxiosRequestConfig) =>
  answer(config, 200, { status: allowed ? { allowed } : { allowed, denied: true } });

const recentEmails = () => ({
  items: [{ metadata: { creationTimestamp: new Date().toISOString() }, status: {} }],
  metadata: {},
});

const INTERNAL = 'etcdserver: request timed out (emails.notification.miloapis.com)';

let sessionCount = 0;

beforeEach(() => {
  vi.clearAllMocks();
  milo.mockReset();
  review.mockReset();
  review.mockImplementation(allow(true));
  clearPlatformSnapshots();
  clearAccessReviewCache();
  session.token = `token-${++sessionCount}`;
});

describe.each([
  ['/growth', 'auditlogqueries'],
  ['/email-delivery', 'emails'],
])('GET /api/platform%s when Milo fails', (path, resource) => {
  it('answers a 5xx with the generic message, its status and the request ID', async () => {
    milo.mockImplementation((config) => answer(config, 503, { message: INTERNAL }));

    const res = await get(path);

    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body).toMatchObject({ requestId: 'req-958', error: SERVER_ERROR_MESSAGE });
    expect(JSON.stringify(body)).not.toContain('etcdserver');
    expect(milo.mock.calls[0][0].url).toContain(resource);
  });

  it("still reports Milo's message", async () => {
    milo.mockImplementation((config) => answer(config, 500, { message: INTERNAL }));

    await get(path);

    expect(captureApiError).toHaveBeenCalledWith(
      expect.any(Error),
      expect.objectContaining({ status: 500, responseData: { message: INTERNAL } })
    );
  });

  it('answers a network failure with a 500 and the generic message', async () => {
    milo.mockImplementation((config) =>
      Promise.reject(new AxiosError('connect ECONNREFUSED 10.12.0.5:443', 'ECONNREFUSED', config))
    );

    const res = await get(path);

    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe(SERVER_ERROR_MESSAGE);
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it('keeps the message of a 403', async () => {
    milo.mockImplementation((config) =>
      answer(config, 403, { message: `${resource} is forbidden`, reason: 'Forbidden' })
    );

    const res = await get(path);

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe(`${resource} is forbidden`);
  });
});

describe('GET /api/platform when Milo answers', () => {
  it('counts creates from the audit log, sending a JSON query with the bearer token', async () => {
    const recent = new Date().toISOString();
    milo.mockImplementation((config) =>
      answer(config, 200, {
        status: {
          results: [
            { objectRef: { name: 'alpha' }, requestReceivedTimestamp: recent },
            // A generateName create: the name is only on the response.
            {
              objectRef: {},
              responseObject: { metadata: { name: 'beta' } },
              requestReceivedTimestamp: recent,
            },
          ],
        },
      })
    );

    const res = await get('/growth');

    expect(res.status).toBe(200);
    expect((await res.json()).data.users).toEqual({ last7d: 2, last30d: 2, truncated: false });
    const config = milo.mock.calls[0][0];
    expect(config.method).toBe('post');
    expect(config.headers.get('Content-Type')).toBe('application/json');
    expect(config.headers.get('Authorization')).toBe(`Bearer ${session.token}`);
  });

  it('counts the last day of emails by delivery state, following the continue token', async () => {
    const recent = new Date().toISOString();
    const email = (status?: string) => ({
      metadata: { creationTimestamp: recent },
      status: status ? { conditions: [{ status }] } : {},
    });
    milo
      .mockImplementationOnce((config) =>
        answer(config, 200, {
          items: [email('True'), email('False')],
          metadata: { continue: 'next' },
        })
      )
      .mockImplementationOnce((config) => answer(config, 200, { items: [email()], metadata: {} }));

    const res = await get('/email-delivery');

    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      delivered: 1,
      failed: 1,
      pending: 1,
      truncated: false,
    });
    const [first, second] = milo.mock.calls.map(
      ([config]) => new URL(config.url ?? '', 'http://milo.test')
    );
    expect(first.pathname).toBe(
      '/apis/notification.miloapis.com/v1alpha1/namespaces/milo-system/emails'
    );
    expect(first.searchParams.get('limit')).toBe('500');
    expect(second.searchParams.get('continue')).toBe('next');
  });
});

describe.each([
  ['/growth', { group: 'activity.miloapis.com', resource: 'auditlogqueries', verb: 'create' }],
  [
    '/email-delivery',
    {
      group: 'notification.miloapis.com',
      resource: 'emails',
      verb: 'list',
      namespace: 'milo-system',
    },
  ],
])('GET /api/platform%s shared between staff', (path, access) => {
  beforeEach(() => {
    milo.mockImplementation((config) =>
      answer(config, 200, { status: { results: [] }, ...recentEmails() })
    );
  });

  it("asks Milo with the caller's token whether they may make the card's calls", async () => {
    await getAs('ana', path);

    const config = review.mock.calls[0][0];
    expect(config.method).toBe('post');
    expect(config.headers.get('Authorization')).toBe('Bearer ana');
    expect(JSON.parse(config.data as string)).toEqual({
      apiVersion: 'authorization.k8s.io/v1',
      kind: 'SelfSubjectAccessReview',
      spec: { resourceAttributes: access },
    });
  });

  it('serves another session from the shared copy, without walking again', async () => {
    const first = await getAs('ana', path);
    const walks = milo.mock.calls.length;

    const second = await getAs('ben', path);

    expect(second.status).toBe(200);
    expect((await second.json()).data).toEqual((await first.json()).data);
    expect(milo).toHaveBeenCalledTimes(walks);
    // Ben was still asked about.
    expect(review.mock.calls.map(([config]) => config.headers.get('Authorization'))).toEqual([
      'Bearer ana',
      'Bearer ben',
    ]);
  });

  it('answers a session Milo denies with a 403, without the copy or a walk', async () => {
    await getAs('ana', path);
    const walks = milo.mock.calls.length;
    review.mockImplementation(allow(false));

    const res = await getAs('eve', path);

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.data).toBeUndefined();
    expect(body.error).toContain(access.resource);
    expect(milo).toHaveBeenCalledTimes(walks);
  });

  it('never walks for a denied session when there is no copy yet', async () => {
    review.mockImplementation(allow(false));

    expect((await getAs('eve', path)).status).toBe(403);
    expect(milo).not.toHaveBeenCalled();
  });

  it('refuses when the permission check itself fails', async () => {
    review.mockImplementation((config) => answer(config, 503, { message: INTERNAL }));

    const res = await getAs('ana', path);

    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe(SERVER_ERROR_MESSAGE);
    expect(milo).not.toHaveBeenCalled();
  });

  it('walks once for sessions that arrive together before there is a copy', async () => {
    session.token = 'ana';
    const [a, b] = await Promise.all([get(path), getAs('ben', path)]);
    const firstWalks = milo.mock.calls.length;

    expect([a.status, b.status]).toEqual([200, 200]);
    clearPlatformSnapshots();
    await getAs('cai', path);
    // One full walk for both sessions: the same number of calls as a lone walk.
    expect(milo.mock.calls.length - firstWalks).toBe(firstWalks);
  });
});

describe('GET /api/platform/email-delivery when a shared walk fails', () => {
  afterEach(() => vi.useRealTimers());

  it("retries with a joining session's own token when the first session's walk is rejected", async () => {
    milo.mockImplementation((config) =>
      config.headers.get('Authorization') === 'Bearer ana'
        ? answer(config, 401, { message: 'Unauthorized', reason: 'Unauthorized' })
        : answer(config, 200, recentEmails())
    );

    session.token = 'ana';
    const anas = get('/email-delivery');
    const bens = getAs('ben', '/email-delivery');
    const [ana, ben] = await Promise.all([anas, bens]);

    expect(ana.status).toBe(401);
    expect(ben.status).toBe(200);
    expect((await ben.json()).data.pending).toBe(1);
  });

  it('keeps serving the copy when a background refresh fails, logging its status', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    milo.mockImplementation((config) => answer(config, 200, recentEmails()));
    await getAs('ana', '/email-delivery');

    vi.setSystemTime(Date.now() + 6 * 60 * 1000);
    milo.mockImplementation((config) => answer(config, 503, { message: INTERNAL }));
    const res = await getAs('ben', '/email-delivery');

    expect(res.status).toBe(200);
    expect((await res.json()).data.pending).toBe(1);
    await vi.waitFor(() =>
      expect(logger.warn).toHaveBeenCalledWith(
        'Platform email delivery card: background refresh failed',
        { error: expect.objectContaining({ status: 503 }) }
      )
    );
  });
});
