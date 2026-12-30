import { sessionUnavailableMiddleware } from './session-unavailable';
import { authenticator } from '@/modules/auth/authenticator';
import { resetSessionRefreshCache } from '@/modules/auth/session-refresh.server';
import { sessionRefreshMiddleware } from '@/server/middleware/session-refresh';
import { sessionCookie } from '@/utils/cookies';
import { Hono } from 'hono';
import { OAuth2RequestError, UnexpectedResponseError } from 'remix-auth-oauth2';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/modules/auth/authenticator', () => ({
  authenticator: { get: vi.fn(), refresh: vi.fn() },
}));

const refresh = vi.mocked(authenticator.refresh);
const URL_ = 'http://localhost:3000/api/plugins/session';
const HOUR_MS = 3_600_000;

async function sessionCookieHeader(expiresInMs: number, refreshToken: string | null = 'refresh') {
  const { headers } = await sessionCookie.set(new Request(URL_), {
    sub: 'u1',
    accessToken: 'access',
    refreshToken,
    expiredAt: new Date(Date.now() + expiresInMs),
  });
  return headers.getSetCookie()[0].split(';')[0];
}

/** The real refresh in front of a route that answers 401 without a live session. */
function ask(cookie?: string, path = '/api/plugins/session') {
  const app = new Hono();
  app.use('/api/plugins/session', sessionUnavailableMiddleware());
  app.use(sessionRefreshMiddleware());
  app.get('*', async (c) => {
    const { data } = await sessionCookie.get(c.req.raw);
    const live = data && new Date(data.expiredAt!).getTime() > Date.now();
    return live ? c.json({ userId: data.sub }) : c.json({ code: 'AUTH_ERROR' }, 401);
  });
  return app.request(`http://localhost:3000${path}`, { headers: cookie ? { Cookie: cookie } : {} });
}

describe('sessionUnavailableMiddleware', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    resetSessionRefreshCache();
    vi.mocked(authenticator.get).mockReturnValue({} as never);
  });

  it.each([
    ['answers 5xx', new UnexpectedResponseError(503)],
    ['cannot be reached', new TypeError('fetch failed')],
  ])('answers 503, not 401, when the identity provider %s', async (_, error) => {
    refresh.mockRejectedValue(error);
    const res = await ask(await sessionCookieHeader(-1000));
    expect(res.status).toBe(503);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.getSetCookie()).toEqual([]); // the browser keeps its session
  });

  it('keeps 401 when the identity provider rejects the session', async () => {
    refresh.mockRejectedValue(new OAuth2RequestError('invalid_grant', null, null, null));
    const res = await ask(await sessionCookieHeader(-1000));
    expect(res.status).toBe(401);
    expect(res.headers.getSetCookie().join()).toContain('_session=; Max-Age=0');
  });

  it('keeps 401 with no session, and with an expired one that cannot be refreshed', async () => {
    expect((await ask()).status).toBe(401);
    expect((await ask(await sessionCookieHeader(-1000, null))).status).toBe(401);
    expect(refresh).not.toHaveBeenCalled();
  });

  it('leaves a live session alone', async () => {
    const res = await ask(await sessionCookieHeader(HOUR_MS));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ userId: 'u1' });
  });

  it('leaves every other path alone', async () => {
    refresh.mockRejectedValue(new TypeError('fetch failed'));
    expect((await ask(await sessionCookieHeader(-1000), '/api/internal/x')).status).toBe(401);
  });
});
