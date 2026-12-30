import { ACCESS_REVIEW_TTL_MS, canAccess, clearAccessReviewCache } from './access-review.server';
import { http } from '@/modules/axios/axios.server';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/config/env.server', () => ({
  env: { API_URL: 'http://milo.test', VERSION: 'test', isDev: false, isDebug: false },
}));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log, default: log };
});

/** Stands in for Milo under the real interceptors. */
const milo = vi.fn<(config: InternalAxiosRequestConfig) => Promise<unknown>>();
http.defaults.adapter = (config) => milo(config) as never;

const reply = (status: number, data: unknown) => (config: InternalAxiosRequestConfig) => {
  const response = { status, statusText: '', headers: {}, config, data };
  return status < 400
    ? Promise.resolve(response)
    : Promise.reject(new AxiosError(`status ${status}`, String(status), config, null, response));
};

const EMAILS = {
  group: 'notification.miloapis.com',
  resource: 'emails',
  verb: 'list',
  namespace: 'milo-system',
} as const;
const AUDIT = { group: 'activity.miloapis.com', resource: 'auditlogqueries', verb: 'create' };

beforeEach(() => {
  milo.mockReset();
  milo.mockImplementation(reply(200, { status: { allowed: true } }));
  clearAccessReviewCache();
});

afterEach(() => vi.useRealTimers());

describe('canAccess', () => {
  it('sends a SelfSubjectAccessReview with the caller token', async () => {
    expect(await canAccess('ana', EMAILS)).toBe(true);

    const config = milo.mock.calls[0][0];
    expect(config.method).toBe('post');
    expect(config.url).toBe('/apis/authorization.k8s.io/v1/selfsubjectaccessreviews');
    expect(config.headers.get('Authorization')).toBe('Bearer ana');
    expect(JSON.parse(config.data as string)).toEqual({
      apiVersion: 'authorization.k8s.io/v1',
      kind: 'SelfSubjectAccessReview',
      spec: { resourceAttributes: EMAILS },
    });
  });

  it('is false when Milo denies, or answers without a status', async () => {
    milo.mockImplementationOnce(reply(200, { status: { allowed: false, denied: true } }));
    expect(await canAccess('eve', EMAILS)).toBe(false);

    milo.mockImplementationOnce(reply(200, {}));
    expect(await canAccess('eve', AUDIT)).toBe(false);
  });

  it('reuses an answer for the same session and question until it expires', async () => {
    vi.useFakeTimers();
    await canAccess('ana', EMAILS);
    await canAccess('ana', EMAILS);
    expect(milo).toHaveBeenCalledOnce();

    vi.advanceTimersByTime(ACCESS_REVIEW_TTL_MS);
    await canAccess('ana', EMAILS);
    expect(milo).toHaveBeenCalledTimes(2);
  });

  it('asks again for another session or another question', async () => {
    await canAccess('ana', EMAILS);
    await canAccess('ben', EMAILS);
    await canAccess('ana', AUDIT);

    expect(milo).toHaveBeenCalledTimes(3);
  });

  it('remembers a denial too', async () => {
    milo.mockImplementation(reply(200, { status: { allowed: false, denied: true } }));
    await canAccess('eve', EMAILS);

    expect(await canAccess('eve', EMAILS)).toBe(false);
    expect(milo).toHaveBeenCalledOnce();
  });

  it('shares one review between concurrent requests', async () => {
    expect(await Promise.all([canAccess('ana', EMAILS), canAccess('ana', EMAILS)])).toEqual([
      true,
      true,
    ]);
    expect(milo).toHaveBeenCalledOnce();
  });

  it('throws when the review fails, and asks again next time', async () => {
    milo.mockImplementationOnce(reply(503, { message: 'unavailable' }));

    await expect(canAccess('ana', EMAILS)).rejects.toThrow();
    expect(await canAccess('ana', EMAILS)).toBe(true);
    expect(milo).toHaveBeenCalledTimes(2);
  });
});
