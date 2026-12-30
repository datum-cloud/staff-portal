import { respondWithApiError } from '@/server/error-response';
import { EnvVariables } from '@/server/iface';
import { logApiSuccess } from '@/server/logger';
import { authMiddleware, getToken } from '@/server/middleware';
import { env } from '@/utils/config/env.server';
import { HttpError, SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { createRequestLogger } from '@/utils/logger';
import { Hono } from 'hono';

const feedback = new Hono<{ Variables: EnvVariables }>();

// Both end up in the upstream URL path, so anything that isn't a plain name
// (e.g. `x/../..`) is rejected.
const SUBMISSION_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;
const UPLOAD_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

// A file is at most 10 MiB, so a download that takes longer than this is stuck.
const DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * Where feedback-uploads is. It sits beside the API (`api.<env>` →
 * `feedback-uploads.<env>`) unless FEEDBACK_UPLOADS_URL says otherwise.
 */
export function feedbackUploadsUrl(
  apiUrl: string = env.API_URL,
  override: string | undefined = env.FEEDBACK_UPLOADS_URL
): string | undefined {
  if (override) return override.replace(/\/+$/, '');
  const url = new URL(apiUrl);
  if (!url.hostname.startsWith('api.')) return undefined;
  url.hostname = `feedback-uploads.${url.hostname.slice('api.'.length)}`;
  return url.origin;
}

/**
 * GET /api/feedback/submissions/:name/attachments/:ref
 *
 * A submission's attachment, fetched from feedback-uploads with the staff
 * member's own token, so the service decides whether they may read it. The
 * internal proxy can't serve it: it only handles JSON.
 */
feedback.get('/submissions/:name/attachments/:ref', authMiddleware(), async (c) => {
  const startTime = performance.now();
  const reqLogger = createRequestLogger(c);
  const requestId = c.get('requestId');
  const path = c.req.path;
  const { name, ref } = c.req.param();

  const fail = (status: 400 | 403 | 404 | 503, code: string, error: string) =>
    c.json({ requestId, code, error, path }, status);

  if (!SUBMISSION_NAME.test(name) || !UPLOAD_REF.test(ref)) {
    return fail(400, 'BAD_REQUEST', 'Not a submission attachment');
  }
  const base = feedbackUploadsUrl();
  if (!base) {
    return fail(503, 'NOT_CONFIGURED', 'Feedback attachments are not set up for this environment');
  }

  try {
    const upstream = await fetch(`${base}/submissions/${name}/attachments/${ref}`, {
      headers: { Authorization: `Bearer ${getToken(c)}` },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });

    if (upstream.status === 404) {
      return fail(404, 'NOT_FOUND', 'Attachment not found');
    }
    if (upstream.status === 401 || upstream.status === 403) {
      return fail(403, 'FORBIDDEN', 'You are not allowed to read this attachment');
    }
    if (!upstream.ok || !upstream.body) {
      throw new Error(`feedback-uploads answered ${upstream.status}`);
    }

    logApiSuccess(reqLogger, {
      path,
      method: c.req.method,
      duration: Math.round(performance.now() - startTime),
      userAgent: c.req.header('User-Agent'),
      ip: c.req.header('x-forwarded-for') || 'unknown',
    });

    const headers = new Headers({
      'Content-Type': upstream.headers.get('content-type') ?? 'application/octet-stream',
      // Always a download: a customer's file is never rendered on the portal's origin.
      'Content-Disposition': attachmentDisposition(upstream.headers.get('content-disposition')),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
    const length = upstream.headers.get('content-length');
    if (length) headers.set('Content-Length', length);
    return new Response(upstream.body, { status: 200, headers });
  } catch (error) {
    // Log and report what went wrong, but don't send the upstream's address
    // or error text to the browser.
    return respondWithApiError(c, error, {
      startTime,
      path,
      logPath: path,
      responseError: new HttpError(SERVER_ERROR_MESSAGE, 500, requestId),
    });
  }
});

/** The upstream's disposition when it is a download, else a bare one. */
function attachmentDisposition(upstream: string | null): string {
  return upstream && /^attachment\b/i.test(upstream) ? upstream : 'attachment';
}

export { feedback as feedbackRoutes };
