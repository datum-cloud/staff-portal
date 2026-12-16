import { env } from '@/utils/config/env.server';
import { NONCE, secureHeaders } from 'hono/secure-headers';

/**
 * The security headers every response from the portal gets.
 *
 * `overwrite: false` keeps a header a handler set itself. The middleware runs
 * after the handler, so without it a route that needs a stricter policy than
 * a page does (the feedback attachment download sends a sandbox CSP with a
 * customer's file) would go out with the page policy instead.
 */
export function secureHeadersMiddleware() {
  return secureHeaders({
    overwrite: false,
    // Equivalent to xPoweredBy: false - Hono doesn't send x-powered-by by default
    xFrameOptions: 'SAMEORIGIN', // Part of frame-src: self
    xContentTypeOptions: 'nosniff',
    referrerPolicy: 'same-origin', // Matches your Helmet config
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      reportTo: env.isDev ? '/' : undefined,
      defaultSrc: ["'self'"],
      connectSrc: [
        "'self'",
        ...(env.isDev ? ['ws:'] : []),
        env.API_URL,
        'https://*.sentry.io',
        'https://*.datum.net',
      ],
      fontSrc: ["'self'", "'unsafe-inline'", 'https://*.jsdelivr.net'],
      frameSrc: ["'self'", 'https://*.sentry.io', 'https://*.datum.net'],
      // Allow HTTPS images for email previews (Resend, Loops, and other email providers)
      imgSrc: ["'self'", 'data:', 'https:'],
      // Allow all script types with nonce
      scriptSrc: ["'strict-dynamic'", "'self'", NONCE],
      // Allow inline scripts with nonce
      scriptSrcElem: ["'strict-dynamic'", "'self'", NONCE],
      // Allow inline event handlers with nonce
      scriptSrcAttr: [NONCE],
      // Allow inline styles for third-party widgets
      styleSrc: ["'self'", "'unsafe-inline'", 'https://*.jsdelivr.net'],
      upgradeInsecureRequests: [],
    },
  });
}
