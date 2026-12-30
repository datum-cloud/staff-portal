import { upstreamUserAgent } from '@/modules/axios/user-agent.server';
import { isWatchRequest } from '@/server/lib/watch';
import { getToken } from '@/server/middleware';
import { BadRequestError } from '@/utils/errors';
import type { Context } from 'hono';

/**
 * True when the current request was aborted by the client going away. Prefers
 * the request signal (the source of truth for a *client* disconnect) over the
 * error's name, so an internal abort — e.g. an upstream timeout controller —
 * isn't misread as a client abort and silently swallowed. Proxy handlers use
 * this to answer a client abort with 499 instead of logging it as an error.
 */
export function isClientAbort(c: Context, error: unknown): boolean {
  return (
    Boolean(c.req.raw.signal?.aborted) || (error instanceof Error && error.name === 'AbortError')
  );
}

export interface ProxyRequest {
  /** Request path with the `/api/internal` prefix stripped, for logging. */
  path: string;
  method: string;
  /** Relative `path?query` for the buffered axios client (its baseURL is the API). */
  target: string;
  /** Absolute upstream URL for the streaming watch client (raw fetch). */
  url: string;
  headers: Record<string, string>;
  body?: string;
  /** True when the caller requested a `?watch=…` stream. */
  isWatch: boolean;
}

/** The path as written and percent-decoded, or null when it can't be decoded. */
function pathForms(path: string): string[] | null {
  try {
    return [path, decodeURIComponent(path)];
  } catch {
    return null;
  }
}

/**
 * True when `path` can only name a resource on the API. Resolved the way a URL
 * parser resolves a link, an absolute or protocol-relative path (also written
 * with backslashes, tabs or another case) lands on its own host instead. The
 * decoded form is checked too, so an encoded one is refused as well, and so is
 * a path that can't be decoded.
 */
function staysOnApi(path: string, apiBaseUrl: string): boolean {
  const base = `${apiBaseUrl}/`;
  return (
    pathForms(path)?.every(
      (form) =>
        !URL.canParse(form) &&
        URL.canParse(form, base) &&
        new URL(form, base).origin === new URL(base).origin
    ) ?? false
  );
}

/**
 * Normalizes an inbound `/api/internal/*` request into the pieces both proxy
 * transports need: the upstream URL/target, the forwarded headers (auth + the
 * client's content-type/accept/user-agent/IP), the body, and whether it's a
 * watch. Shared so the streaming and buffered paths can't drift on how they
 * build the upstream call.
 *
 * The headers carry the caller's token, so a path that names any host but the
 * API's throws a 400 `BadRequestError` before anything is sent.
 */
export async function buildProxyRequest(c: Context, apiBaseUrl: string): Promise<ProxyRequest> {
  const path = c.req.path.replace(/^\/api\/internal/, '').replace(/^\//, '');
  if (!staysOnApi(path, apiBaseUrl)) {
    throw new BadRequestError('Invalid API path', c.get('requestId'));
  }

  const searchParams = c.req.query();
  const queryString = new URLSearchParams(searchParams).toString();
  const target = queryString ? `${path}?${queryString}` : path;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${getToken(c)}`,
  };
  const contentType = c.req.header('Content-Type');
  if (contentType) headers['Content-Type'] = contentType;
  const accept = c.req.header('Accept');
  if (accept) headers['Accept'] = accept;
  headers['User-Agent'] = upstreamUserAgent(c.req.header('User-Agent'));
  // Forward the client IP so the API server audit log captures it in sourceIPs.
  const clientIP = c.req.header('X-Forwarded-For')?.split(',')[0]?.trim();
  if (clientIP) headers['X-Forwarded-For'] = clientIP;

  let body: string | undefined;
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
    body = await c.req.text();
  }

  return {
    path,
    method: c.req.method,
    target,
    url: `${apiBaseUrl}/${target}`,
    headers,
    body,
    isWatch: isWatchRequest(searchParams.watch),
  };
}
