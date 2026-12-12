import { withMiloKeepAlive } from '@/modules/axios/milo-keep-alive.server';
import { HttpError, SERVER_ERROR_MESSAGE } from '@/utils/errors';

const DISABLED_VALUES = new Set(['', 'false', '0']);

export function isWatchRequest(watch: string | undefined): boolean {
  return watch !== undefined && !DISABLED_VALUES.has(watch.toLowerCase());
}

export interface WatchProxyOptions {
  url: string;
  method: string;
  headers: Record<string, string>;
  requestId?: string;
  signal: AbortSignal;
  body?: string;
}

export async function proxyWatch(
  { url, method, headers, requestId, signal, body }: WatchProxyOptions,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const upstream = await fetchImpl(
    url,
    withMiloKeepAlive(url, {
      method,
      headers: { ...headers, 'X-Request-ID': requestId ?? '' },
      signal,
      ...(body && { body }),
    })
  );

  const contentType = upstream.headers.get('Content-Type') ?? 'application/json';

  // A failed watch is a one-shot error (a single K8s Status, then the upstream
  // closes), not a stream — fetch never rejects on HTTP status. Read it into a
  // finite body carrying the real status so the caller can log/report it (via
  // `logApiError`, which clones + parses a Response). The caller then passes it
  // through `toBrowserWatchResponse`, so a 5xx body isn't sent to the browser.
  if (!upstream.ok) {
    const errorBody = await upstream.text().catch(() => '');
    return new Response(errorBody, {
      status: upstream.status,
      headers: { 'Content-Type': contentType },
    });
  }

  // 2xx: pipe the live stream straight to the client, unbuffered and untimed.
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Expires: '0',
    },
  });
}

/**
 * The failed watch response the browser may see. A 5xx body is internal detail
 * (the caller has already logged and reported it), so it is replaced with the
 * generic message under the same status and request ID. Anything else passes
 * through unchanged.
 */
export function toBrowserWatchResponse(response: Response, requestId: string): Response {
  if (response.status < 500) return response;
  return new HttpError(SERVER_ERROR_MESSAGE, response.status, requestId).toResponse();
}
