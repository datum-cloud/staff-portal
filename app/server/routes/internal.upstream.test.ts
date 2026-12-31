import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import { requestId } from 'hono/request-id';
import { createServer, request, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ API_URL: '', VERSION: 'test', isDebug: false, isDev: false }));

vi.mock('@/utils/config/env.server', () => ({ env }));
vi.mock('@/server/middleware', () => ({
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => 'fake-token',
}));
vi.mock('@/server/logger', () => ({ logApiError: vi.fn(), logApiSuccess: vi.fn() }));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { captureApiError: vi.fn(), createRequestLogger: () => log, logger: log };
});

interface Received {
  method?: string;
  url?: string;
  headers: IncomingHttpHeaders;
  body: string;
}

const listen = async (server: Server): Promise<number> => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return (server.address() as AddressInfo).port;
};

/** A server that records what it was sent and answers with JSON. */
const recorder = (received: Received[]): Server =>
  createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    received.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: Buffer.concat(chunks).toString(),
    });
    res.setHeader('Content-Type', 'application/json');
    res.end('{"kind":"List"}');
  });

const apiReceived: Received[] = [];
const otherReceived: Received[] = [];
const api = recorder(apiReceived);
const other = recorder(otherReceived);
let portal: ServerType;
let portalPort: number;
let otherHost: string;

beforeAll(async () => {
  env.API_URL = `http://127.0.0.1:${await listen(api)}`;
  otherHost = `127.0.0.1:${await listen(other)}`;

  // The axios client reads API_URL when it loads, so the route loads after it is set.
  const { internalRoutes } = await import('./internal');
  const app = new Hono();
  app.use(requestId({ generator: () => 'req-1' }));
  app.route('/api/internal', internalRoutes);
  portalPort = await new Promise<number>((resolve) => {
    portal = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, (info) =>
      resolve(info.port)
    );
  });
});

afterAll(() => {
  [api, other, portal].forEach((server) => server.close());
});

beforeEach(() => {
  apiReceived.length = 0;
  otherReceived.length = 0;
});

/** Sends the path exactly as written; `fetch` would normalize it first. */
const send = (path: string, method = 'GET', body?: string) =>
  new Promise<{ status?: number; body: string }>((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port: portalPort,
        path: `/api/internal${path}`,
        method,
        headers: body ? { 'Content-Type': 'application/json' } : {},
      },
      async (res) => {
        const chunks: Buffer[] = [];
        for await (const chunk of res) chunks.push(chunk as Buffer);
        resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() });
      }
    );
    req.on('error', reject);
    req.end(body);
  });

const transports = [
  ['buffered', ''],
  ['watch', '?watch=true'],
] as const;

describe.each(transports)('internal proxy upstream (%s)', (_name, query) => {
  it.each([
    ['absolute URL', '/http://HOST/x'],
    ['other scheme', '/https://HOST/x'],
    ['mixed-case scheme', '/HtTp://HOST/x'],
    ['scheme without slashes', '/http:HOST/x'],
    ['other scheme without slashes', '/https:HOST/x'],
    ['scheme with one slash', '/http:/HOST/x'],
    ['encoded slashes before a bad escape', '/%2F%2FHOST/%ZZ'],
    ['encoded scheme separator before a bad escape', '/http%3A//HOST/%C0'],
    ['userinfo', '/http://user@HOST/x'],
    ['protocol-relative', '///HOST/x'],
    ['encoded slashes', '/%2F%2FHOST/x'],
    ['encoded scheme separator', '/http%3A//HOST/x'],
    ['fully encoded URL', '/http%3A%2F%2FHOST%2Fx'],
    ['encoded letter in the scheme', '/%68ttp://HOST/x'],
    ['encoded tab in the scheme', '/ht%09tp://HOST/x'],
    ['encoded leading space', '/%20http://HOST/x'],
    ['backslashes', '/\\\\HOST/x'],
    ['encoded backslashes', '/%5C%5CHOST/x'],
    ['backslashes after the scheme', '/http:\\\\HOST/x'],
    ['encoded backslashes after the scheme', '/http:%5C%5CHOST/x'],
    ['dot segments', '/apis/x/../../http://HOST/x'],
    ['encoded dot segments', '/apis/x/%2e%2e/%2E%2E/http://HOST/x'],
    ['dot segments before a protocol-relative URL', '/apis/..///HOST/x'],
  ])('refuses a path that names another host: %s', async (_form, path) => {
    const res = await send(path.replace('HOST', otherHost) + query);

    expect(otherReceived).toEqual([]);
    expect(apiReceived).toEqual([]);
    expect(res.status).toBe(400);
  });

  it.each([
    ['a list', '/apis/a.example.com/v1/things', '/apis/a.example.com/v1/things'],
    ['a second leading slash', '//apis/x', '/apis/x'],
    ['a colon in a later segment', '/apis/x/system:admin', '/apis/x/system:admin'],
    ['an encoded slash in a name', '/apis/x/a%2Fb', '/apis/x/a%2Fb'],
    ['an encoded percent sign in a name', '/apis/x/a%25b', '/apis/x/a%25b'],
    ['a URL inside a name', '/apis/x/http%3A%2F%2Fh', '/apis/x/http%3A%2F%2Fh'],
  ])('sends %s to the API with the token', async (_form, path, upstream) => {
    const res = await send(path + query);

    expect(res.status).toBe(200);
    expect(otherReceived).toEqual([]);
    expect(apiReceived).toHaveLength(1);
    // The watch transport has always kept a second leading slash.
    expect(apiReceived[0].url?.replace(/^\/+/, '/')).toBe(upstream + query);
    expect(apiReceived[0].headers.authorization).toBe('Bearer fake-token');
  });
});

describe.each(transports)('internal proxy paths that stay on the API (%s)', (_name, query) => {
  it.each([
    ['a URL after a second slash', '//http://HOST/x'],
    ['one slash and a host', '//HOST/x'],
    ['a double-encoded URL', '/http%253A%252F%252FHOST/x'],
    ['dot segments above the root', '/../../../HOST/x'],
  ])('never reaches the other host: %s', async (_form, path) => {
    await send(path.replace('HOST', otherHost) + query);

    expect(otherReceived).toEqual([]);
  });
});

describe('internal proxy requests to the API', () => {
  it('keeps the query, including a URL in a value', async () => {
    await send('/apis/x?limit=5&fieldSelector=spec.url%3Dhttps%3A%2F%2Fh%2Fp');

    expect(apiReceived[0].url).toBe('/apis/x?limit=5&fieldSelector=spec.url%3Dhttps%3A%2F%2Fh%2Fp');
  });

  it('forwards the method and body', async () => {
    const res = await send('/apis/x', 'POST', '{"a":1}');

    expect(res.status).toBe(200);
    expect(apiReceived[0]).toMatchObject({ method: 'POST', body: '{"a":1}' });
  });

  it('refuses a write that names another host', async () => {
    const res = await send(`/http://${otherHost}/x`, 'POST', '{"a":1}');

    expect(otherReceived).toEqual([]);
    expect(res.status).toBe(400);
  });
});
