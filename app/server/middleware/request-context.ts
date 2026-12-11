import { authenticator } from '@/modules/auth';
import { withRequestContext, getRequestContext } from '@/modules/axios/axios.server';
import { upstreamUserAgent } from '@/modules/axios/user-agent.server';
import { requestIdContext } from '@/server/context';
import { Context, Next } from 'hono';
import { createMiddleware } from 'hono/factory';
import type { RouterContextProvider } from 'react-router';

/**
 * Hono middleware that automatically sets up request context for the entire request lifecycle.
 * This ensures the request ID from Hono is available in all axios calls, and the bearer token
 * is available to the GraphQL URQL client via AsyncLocalStorage.
 *
 * Note: authMiddleware runs per-route (after this middleware), so c.get('token') is undefined
 * here. We read the session directly from the cookie — the same call authMiddleware makes —
 * so the token is available to server-side GraphQL clients without a proxy round-trip.
 */
export function requestContextMiddleware() {
  return createMiddleware(async (c: Context, next: Next) => {
    const requestId = c.get('requestId');
    // Stored in the form sent upstream, so the axios and GraphQL clients forward the same value.
    const userAgent = upstreamUserAgent(c.req.header('User-Agent'));

    // Read the session token directly from the cookie (same as authMiddleware does).
    // authMiddleware is per-route and hasn't run yet, so we cannot use c.get('token').
    // sessionRefreshMiddleware runs first and swaps in a request carrying refreshed
    // cookies, so this read and authMiddleware's both see the current token.
    const session = await authenticator.getSession(c.req.raw).catch(() => null);

    return withRequestContext(
      {
        requestId,
        token: session?.accessToken ?? '',
        userId: session?.sub ?? '',
        userAgent,
      },
      async () => {
        await next();
      }
    );
  });
}

/**
 * Alternative: Higher-order function that automatically wraps loader functions with request context
 * Usage: export const loader = withRequestContextWrapper(async ({ params, request, context }) => { ... })
 */
export function withRequestContextWrapper<T extends (...args: any[]) => any>(loader: T): T {
  return ((...args: Parameters<T>) => {
    const loaderArgs = args[0] as { context?: Readonly<RouterContextProvider> };
    const requestId = loaderArgs?.context?.get(requestIdContext);

    if (requestId) {
      // Carry through token/userId/userAgent already set by requestContextMiddleware
      // so server-side GraphQL calls inside the loader are authenticated.
      const existing = getRequestContext() ?? {};
      return withRequestContext({ ...existing, requestId }, () => loader(...args));
    }

    return loader(...args);
  }) as T;
}
