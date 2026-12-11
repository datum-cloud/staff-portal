import { env } from '@/utils/config/env.server';

const PRODUCT = 'datum-staff-portal';

/**
 * The User-Agent for a request to a Datum backend: the portal's product token,
 * then the browser's User-Agent when the request is made for a browser user.
 *
 * Activity labels each change with the client that made it from this header
 * alone, so every upstream request must carry it in this form.
 */
export function upstreamUserAgent(browserUserAgent?: string | null): string {
  const browser = browserUserAgent?.trim();
  // Already in upstream form (the request context stores it that way).
  if (browser?.startsWith(`${PRODUCT}/`)) return browser;

  const version = env.VERSION.replace(/[^A-Za-z0-9._+-]/g, '') || 'dev';
  const product = `${PRODUCT}/${version}`;
  return browser ? `${product} ${browser}` : product;
}
