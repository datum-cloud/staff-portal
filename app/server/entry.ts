import { api, API_BASENAME } from './routes/api';
import { authenticator, initializeAuthenticator } from '@/modules/auth';
import { sessionUnavailableMiddleware } from '@/modules/plugins/server/session-unavailable';
import { nodeAdapter } from '@/server/adapter/node';
import { EnvVariables } from '@/server/iface';
import {
  cookieUpgradeMiddleware,
  honoLoggerMiddleware,
  requestContextMiddleware,
  sessionRefreshMiddleware,
} from '@/server/middleware';
import { secureHeadersMiddleware } from '@/server/middleware/secure-headers';
import { env } from '@/utils/config/env.server';
import { logger } from '@/utils/logger';
import { prometheus } from '@hono/prometheus';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';

// Create the Hono app
const app = new Hono<{ Variables: EnvVariables }>();

// Prometheus metrics (OpenTelemetry handled by observability factory)
if (env.isOtelEnabled) {
  const { printMetrics, registerMetrics } = prometheus({ collectDefaultMetrics: true });
  app.use('*', registerMetrics);
  app.get('/metrics', printMetrics);
  // OpenTelemetry is now handled by the observability factory, not Hono middleware
}

app.use(requestId());

// Must wrap the refresh: it compares the request before and after it.
app.use('/api/plugins/session', sessionUnavailableMiddleware());

// Refresh an expiring session first, so everything after it reads the new token.
app.use(sessionRefreshMiddleware());

app.use(requestContextMiddleware());

app.use(honoLoggerMiddleware());

// Re-issue pre-encryption session cookies encrypted.
app.use(cookieUpgradeMiddleware());

app.use('*', secureHeadersMiddleware());

app.route(API_BASENAME, api);

app.get('/_healthz', (c) => {
  return c.json({ status: 'healthy' });
});

app.get('/_readyz', (c) => {
  return c.json({ status: 'ready' });
});

app.get('/.well-known/appspecific/com.chrome.devtools.json', (c) => {
  return c.json({ message: 'DevTools configuration served!' });
});

// Initialize authenticator strategies (non-blocking)
initializeAuthenticator(authenticator).catch((error) => {
  logger.error('Authenticator initialization failed', { error: error.message });
});

// React Router SSR. In production the adapter starts the HTTP server itself,
// so this is the only server: observability/start.js must not start another.
const server = nodeAdapter(app);

export default import.meta.env.PROD ? server : await server;
