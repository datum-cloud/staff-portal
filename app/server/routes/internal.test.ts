import { internalRoutes } from './internal';
import { logApiError } from '@/server/logger';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { captureApiError } from '@/utils/logger';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/config/env.server', () => ({
  env: { API_URL: 'http://milo.test', VERSION: 'test', isDebug: false },
}));
vi.mock('@/server/middleware', () => ({
  // Signed-in staff: the route reads the token through `getToken`.
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => 'token',
}));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn(), logApiSuccess: vi.fn() }));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log };
});

const INTERNAL = 'connect ECONNREFUSED 10.12.0.5:6443';

const app = new Hono();
app.use(requestId({ generator: () => 'req-watch' }));
app.route('/api/internal', internalRoutes);

const watch = () =>
  app.fetch(
    new Request('http://localhost/api/internal/apis/activity/v1alpha1/activities?watch=true')
  );

describe('internal proxy: a watch whose fetch rejects', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('answers 500 with the generic message and the request ID', async () => {
    const rejectingFetch = vi.fn().mockRejectedValue(new TypeError(INTERNAL));
    vi.stubGlobal('fetch', rejectingFetch);

    const res = await watch();

    // The failure must come from opening the watch, not from building the request.
    expect(rejectingFetch).toHaveBeenCalledOnce();
    // Opened on Milo's keep-alive pool.
    expect(rejectingFetch.mock.calls[0][1]).toHaveProperty('dispatcher');
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body).toMatchObject({ requestId: 'req-watch', error: SERVER_ERROR_MESSAGE });
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
  });

  it('still logs and reports the original exception', async () => {
    const failure = new TypeError(INTERNAL);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));

    await watch();

    expect(logApiError).toHaveBeenCalledWith(expect.anything(), failure, expect.anything());
    expect(captureApiError).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ requestId: 'req-watch' })
    );
  });

  it('answers 499 when the client went away', async () => {
    const abort = new Error('The operation was aborted');
    abort.name = 'AbortError';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(abort));

    const res = await watch();

    expect(res.status).toBe(499);
    expect(logApiError).not.toHaveBeenCalled();
  });
});
