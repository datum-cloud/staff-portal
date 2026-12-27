/**
 * The plugin data path: every call goes through staff-portal's `/api/internal`
 * proxy, which carries the staff member's own token.
 *
 * That proxy wraps a buffered response as `{requestId, code, data, path}` and
 * a failure as `{requestId, code, error, path}`. The SDK promises plugins a
 * plain `fetch` Response with the Kubernetes body, the same as cloud-portal's
 * unwrapped `/api/proxy`, so the envelope is removed here. Watch requests
 * (`?watch=`) are streamed by the proxy without an envelope and pass through
 * untouched.
 */

export const INTERNAL_PROXY_PREFIX = '/api/internal';

/** Path of a project's control plane on the Milo API. */
export function projectControlPlanePath(projectName: string): string {
  return `/apis/resourcemanager.miloapis.com/v1alpha1/projects/${encodeURIComponent(projectName)}/control-plane`;
}

/**
 * The proxy prefix for a scope: the project's control plane when a project is
 * named, otherwise the platform API itself.
 */
export function scopedApiBase(projectName?: string): string {
  return projectName
    ? `${INTERNAL_PROXY_PREFIX}${projectControlPlanePath(projectName)}`
    : INTERNAL_PROXY_PREFIX;
}

/** Joins a base and a Kubernetes API path, tolerating a missing leading slash. */
export function joinApiPath(base: string, path: string): string {
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

/** Whether a request URL asks the proxy for a watch stream. */
export function isWatchPath(path: string): boolean {
  const query = path.split('?')[1];
  if (!query) return false;
  const watch = new URLSearchParams(query).get('watch');
  return watch !== null && !['', 'false', '0'].includes(watch.toLowerCase());
}

interface ProxyEnvelope {
  requestId?: string;
  code?: string;
  data?: unknown;
  error?: string;
}

function isEnvelope(body: unknown): body is ProxyEnvelope {
  return (
    typeof body === 'object' &&
    body !== null &&
    'requestId' in body &&
    'code' in body &&
    ('data' in body || 'error' in body)
  );
}

/** A Kubernetes `Status` body for a failed request, so plugins parse one error shape. */
export function failureStatus(status: number, message: string, reason?: string) {
  return {
    kind: 'Status',
    apiVersion: 'v1',
    metadata: {},
    status: 'Failure',
    message,
    ...(reason && { reason }),
    code: status,
  };
}

/** Statuses a `Response` must be built without a body for. */
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * Replaces the proxy envelope with the upstream body: `data` on success, and a
 * Kubernetes `Status` carrying the proxy's `error` message on failure. The
 * status code is kept, and the proxy's request ID moves to `X-Request-Id`.
 * Text (pod logs, YAML) arrives as a string in `data` and is returned as it is;
 * the envelope drops its content type, so it is always `text/plain`.
 * A body that is not an envelope (a 499, an HTML error page) passes through.
 */
export async function unwrapProxyResponse(response: Response): Promise<Response> {
  if (NULL_BODY_STATUSES.has(response.status)) return response;
  const text = await response.text();
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    body = undefined;
  }

  if (!isEnvelope(body)) {
    return new Response(text, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  }

  const isText = response.ok && typeof body.data === 'string';
  const headers = new Headers({
    'Content-Type': isText ? 'text/plain; charset=utf-8' : 'application/json',
  });
  if (body.requestId) headers.set('X-Request-Id', body.requestId);

  const init = { status: response.status, statusText: response.statusText, headers };
  if (isText) return new Response(body.data as string, init);

  const payload = response.ok
    ? body.data
    : failureStatus(
        response.status,
        body.error ?? `Request failed (${response.status})`,
        body.code
      );

  return new Response(payload === undefined ? null : JSON.stringify(payload), init);
}

/**
 * A `fetch` bound to one proxy base. Sends the session cookie, asks for JSON,
 * and unwraps the envelope on everything except watch streams.
 */
export function createScopedFetch(base: string, fetchImpl?: typeof fetch) {
  return async (path: string, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    if (!headers.has('Accept')) headers.set('Accept', 'application/json');
    // The global is read per call, so instrumentation that wraps `fetch`
    // after this was created (Sentry) still sees plugin requests.
    const response = await (fetchImpl ?? fetch)(joinApiPath(base, path), {
      ...init,
      headers,
      credentials: 'include',
    });
    return isWatchPath(path) ? response : unwrapProxyResponse(response);
  };
}
