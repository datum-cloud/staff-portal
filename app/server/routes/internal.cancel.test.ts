import { internalRoutes } from './internal';
import { http } from '@/modules/axios/axios.server';
import { logApiError, logApiSuccess } from '@/server/logger';
import { captureApiError, logger } from '@/utils/logger';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/middleware', () => ({
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => 'token',
}));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn(), logApiSuccess: vi.fn() }));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log };
});

const PROJECT = '/apis/resourcemanager.miloapis.com/v1alpha1/projects/p1';
const SEARCH = '/apis/search.miloapis.com/v1alpha1/resourcesearchqueries';

let milo: Server;
let portal: ServerType;
let miloCalls: ServerResponse[] = [];
const onBrowserLeft = vi.fn();

const portOf = (server: { address(): unknown }) => (server.address() as AddressInfo).port;

/** Sends a request as the browser would, and leaves once Milo has received it. */
async function leaveDuring(method: string, path: string) {
  const browser = new AbortController();
  const response = fetch(`http://127.0.0.1:${portOf(portal)}/api/internal${path}`, {
    method,
    signal: browser.signal,
    ...(method !== 'GET' && { body: '{}', headers: { 'Content-Type': 'application/json' } }),
  });
  response.catch(() => {});
  await vi.waitFor(() => expect(miloCalls).toHaveLength(1));
  browser.abort();
  await vi.waitFor(() => expect(onBrowserLeft).toHaveBeenCalled());
  return miloCalls[0];
}

beforeAll(async () => {
  // Milo holds every call open until the test answers it.
  milo = createServer((_req, res) => void miloCalls.push(res)).listen(0, '127.0.0.1');
  await vi.waitFor(() => expect(milo.listening).toBe(true));
  http.defaults.baseURL = `http://127.0.0.1:${portOf(milo)}`;

  const app = new Hono();
  app.use(requestId({ generator: () => 'req-cancel' }));
  app.use(async (c, next) => {
    c.req.raw.signal.addEventListener('abort', onBrowserLeft);
    await next();
  });
  app.route('/api/internal', internalRoutes);
  portal = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' });
  await vi.waitFor(() => expect(portOf(portal)).toBeGreaterThan(0));
});

afterAll(() => {
  milo.closeAllConnections();
  milo.close();
  portal.close();
});

beforeEach(() => {
  miloCalls = [];
  vi.clearAllMocks();
});

describe('internal proxy: the browser leaves before Milo answers', () => {
  it.each([
    ['a read', 'GET', PROJECT],
    ['a search', 'POST', SEARCH],
  ])('cancels %s without reporting an error', async (_name, method, path) => {
    const call = await leaveDuring(method, path);

    await vi.waitFor(() => expect(call.destroyed).toBe(true));
    expect(call.writableEnded).toBe(false);
    expect(logger.error).not.toHaveBeenCalled();
    expect(logApiError).not.toHaveBeenCalled();
    expect(captureApiError).not.toHaveBeenCalled();
  });

  it.each([
    ['a create', 'POST', '/apis/resourcemanager.miloapis.com/v1alpha1/projects'],
    ['a save', 'PATCH', PROJECT],
    ['a delete', 'DELETE', PROJECT],
  ])('lets %s finish', async (_name, method, path) => {
    const call = await leaveDuring(method, path);

    expect(call.destroyed).toBe(false);
    call.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');

    await vi.waitFor(() => expect(logApiSuccess).toHaveBeenCalledOnce());
  });
});
