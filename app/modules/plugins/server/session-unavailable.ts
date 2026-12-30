import { createMiddleware } from 'hono/factory';

const hasSession = (request: Request): boolean =>
  /(^|;\s*)_session=/.test(request.headers.get('Cookie') ?? '');

/**
 * For `GET /api/plugins/session` only, registered ahead of
 * `sessionRefreshMiddleware`: answers 503 instead of 401 when the identity
 * provider can't be reached.
 *
 * During an outage the refresh runs the request without its session but leaves
 * the browser's cookie alone, so the route's 401 would read as "signed out" and
 * plugins would discard their data. A session that is really over differs: its
 * cookie is cleared on the response, or is still on the request. On 503 the
 * session monitor keeps its hold and asks again.
 */
export function sessionUnavailableMiddleware() {
  return createMiddleware(async (c, next) => {
    const cameWithSession = hasSession(c.req.raw);
    await next();
    const cleared = c.res.headers.getSetCookie().some((value) => value.startsWith('_session='));
    if (c.res.status !== 401 || !cameWithSession || hasSession(c.req.raw) || cleared) return;
    c.res = c.json({ code: 'SESSION_CHECK_UNAVAILABLE' }, 503, { 'Cache-Control': 'no-store' });
  });
}
