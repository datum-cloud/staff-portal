import { apiRequest } from '@/modules/axios/axios.server';
import { withMiloKeepAlive } from '@/modules/axios/milo-keep-alive.server';
import { respondWithApiError } from '@/server/error-response';
import { EnvVariables } from '@/server/iface';
import { buildProxyRequest, isClientAbort, type ProxyRequest } from '@/server/lib/proxy';
import { isWatchRequest, proxyWatch, toBrowserWatchResponse } from '@/server/lib/watch';
import { logApiError, logApiSuccess } from '@/server/logger';
import { authMiddleware } from '@/server/middleware';
import { createSuccessResponseWithHeaders, extractRequestContext } from '@/server/response';
import { env } from '@/utils/config/env.server';
import { AppError, HttpError, SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { captureApiError, createRequestLogger } from '@/utils/logger';
import { Hono } from 'hono';

/**
 * Internal API proxy — catch-all for `/api/internal/*`. Forwards the browser's
 * request to the Datum API with the caller's bearer token, on one of two
 * transports:
 *
 * - **Watch** (`?watch=…`): piped straight through unbuffered, since the stream
 *   never completes and the JSON envelope would corrupt the newline-delimited
 *   events (see `lib/watch.ts`).
 * - **Everything else**: buffered through the axios client, which throws typed
 *   `AppError`s that the shared catch turns into the standard error envelope.
 *
 * Both share `buildProxyRequest` for prep and the same success/error logging.
 */
/**
 * `fetch` on Milo's keep-alive pool. Chosen here rather than in `proxyWatch`,
 * which stays free of server config so component tests can load it.
 */
const fetchOnMiloPool: typeof fetch = (input, init = {}) =>
  fetch(input, withMiloKeepAlive(String(input), init));

/** A search is a POST that stores nothing. */
const SEARCH_PATH = /^apis\/search\.miloapis\.com\/[^/]+\/resourcesearchqueries$/;

/**
 * True when the request changes nothing in Milo, so it can stop once the
 * browser no longer wants the answer. A write always runs to the end: cutting
 * it off would leave nobody knowing whether it was applied.
 */
const isReadOnly = ({ method, path }: ProxyRequest): boolean =>
  method === 'GET' || method === 'HEAD' || (method === 'POST' && SEARCH_PATH.test(path));

export const internalRoutes = new Hono<{ Variables: EnvVariables }>();

internalRoutes.all('/*', authMiddleware(), async (c) => {
  const startTime = performance.now();
  const reqLogger = createRequestLogger(c);
  const reqId = c.get('requestId');
  const requestContext = extractRequestContext(c);

  reqLogger.info('API Request Started', requestContext);

  try {
    const req = await buildProxyRequest(c, env.API_URL);
    const logContext = {
      path: req.path,
      method: req.method,
      userAgent: requestContext.userAgent,
      ip: requestContext.ip,
    };

    if (req.isWatch) {
      const watchResponse = await proxyWatch(
        {
          url: req.url,
          method: req.method,
          headers: req.headers,
          requestId: reqId,
          signal: c.req.raw.signal,
          body: req.body,
        },
        fetchOnMiloPool
      );
      const duration = Math.round(performance.now() - startTime);

      // A watch that opened non-2xx is a failed request, not a live stream, and
      // `fetch` never throws on HTTP status — so log + report it here (parity
      // with the buffered path's catch). The client gets the real status; a 4xx
      // keeps its upstream body, a 5xx gets the generic message.
      if (!watchResponse.ok) {
        await logApiError(reqLogger, watchResponse.clone(), { ...logContext, duration });
        const watchError = new Error(`Watch request failed: ${req.method} ${req.path}`);
        watchError.name = 'WatchRequestError';
        captureApiError(watchError, {
          url: req.path,
          method: req.method,
          status: watchResponse.status,
          requestId: reqId,
        });
      } else {
        logApiSuccess(reqLogger, { ...logContext, duration });
      }

      // Logged and reported above with the upstream body; a 5xx body itself
      // doesn't go to the browser.
      return toBrowserWatchResponse(watchResponse, reqId);
    }

    const response = await apiRequest({
      method: req.method,
      url: req.target,
      headers: req.headers,
      ...(req.body && { data: req.body }),
      ...(isReadOnly(req) && { signal: c.req.raw.signal }),
    }).execute();

    logApiSuccess(reqLogger, {
      ...logContext,
      duration: Math.round(performance.now() - startTime),
    });

    return createSuccessResponseWithHeaders(c, reqId, response, req.path);
  } catch (error) {
    // Client went away mid-request — answer 499 rather than logging it as an
    // error / reporting it to Sentry (see isClientAbort).
    if (isClientAbort(c, error)) {
      return new Response(null, { status: 499 });
    }

    const path = c.req.path.replace(/^\/api\/internal/, '').replace(/^\//, '');
    // A watch whose fetch rejected (Milo unreachable, connection reset) never
    // got an answer to pass through `toBrowserWatchResponse`. The exception is
    // logged and reported as it is; the browser gets the generic message.
    const isWatchTransportFailure =
      isWatchRequest(c.req.query('watch')) && !(error instanceof AppError);
    return respondWithApiError(c, error, {
      startTime,
      path,
      logPath: path,
      ...(isWatchTransportFailure && {
        responseError: new HttpError(SERVER_ERROR_MESSAGE, 500, reqId),
      }),
    });
  }
});
