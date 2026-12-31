import { http } from './axios.server';
import { isMiloUrl, withMiloKeepAlive } from './milo-keep-alive.server';
import { Agent as HttpAgent } from 'node:http';
import {
  createServer as createNetServer,
  type AddressInfo,
  type Server,
  type Socket,
} from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({ API_URL: '', VERSION: 'test', isDev: false }));

vi.mock('@/utils/config/env.server', () => ({ env }));
vi.mock('@/utils/logger', () => ({
  logger: { error: vi.fn(), debug: vi.fn(), info: vi.fn(), warn: vi.fn() },
  captureApiError: vi.fn(),
}));

/** Longer than both client defaults (undici 4 s, Node 5 s). */
const IDLE_GAP_MS = 6_000;

// A bare HTTP/1.1 server, like the gateway: it keeps idle connections open
// and sends no Keep-Alive hint (Node's own server would, and clients honour it).
// Each answer is the number of the connection the request came in on.
let connections = 0;
const server: Server = createNetServer((socket) => {
  const id = ++connections;
  let buffered = '';
  socket.on('data', (chunk) => {
    buffered += chunk.toString();
    // GETs only: each request ends at its blank line.
    while (buffered.includes('\r\n\r\n')) {
      buffered = buffered.slice(buffered.indexOf('\r\n\r\n') + 4);
      const body = String(id);
      socket.write(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
    }
  });
});

let miloOrigin: string;
/** Same server, different origin: stands in for any other host. */
let otherOrigin: string;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  miloOrigin = `http://127.0.0.1:${port}`;
  otherOrigin = `http://localhost:${port}`;
  env.API_URL = miloOrigin;
});

const openSockets = new Set<Socket>();
server.on('connection', (socket) => {
  openSockets.add(socket);
  socket.on('close', () => openSockets.delete(socket));
});

afterAll(() => {
  openSockets.forEach((socket) => socket.destroy());
  server.close();
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const viaAxios = async (origin: string, config: Parameters<typeof http.get>[1] = {}) =>
  Number((await http.get('/version', { baseURL: origin, ...config })).data);

const viaFetch = async (origin: string) => {
  const url = `${origin}/version`;
  return Number(await (await fetch(url, withMiloKeepAlive(url, {}))).text());
};

/** Connection numbers of two calls with an idle gap between them. */
const acrossIdleGap = async (call: () => Promise<number>) => {
  const before = await call();
  await pause(IDLE_GAP_MS);
  return [before, await call()];
};

describe('isMiloUrl', () => {
  it('matches the API_URL origin only', () => {
    expect(isMiloUrl(`${miloOrigin}/apis/x`)).toBe(true);
    expect(isMiloUrl(`${otherOrigin}/apis/x`)).toBe(false);
    expect(isMiloUrl('not a url')).toBe(false);
  });
});

describe.concurrent('connections after an idle gap longer than the client defaults', () => {
  it('server axios reuses its connection to Milo', { timeout: 15_000 }, async () => {
    const [before, after] = await acrossIdleGap(() => viaAxios(miloOrigin));
    expect(after).toBe(before);
  });

  it('server fetch reuses its connection to Milo', { timeout: 15_000 }, async () => {
    const [before, after] = await acrossIdleGap(() => viaFetch(miloOrigin));
    expect(after).toBe(before);
  });

  it('other hosts keep the default and reconnect', { timeout: 15_000 }, async () => {
    const [axiosBefore, axiosAfter] = await acrossIdleGap(() => viaAxios(otherOrigin));
    expect(axiosAfter).not.toBe(axiosBefore);
  });

  it('fetch to other hosts keeps the default and reconnects', { timeout: 15_000 }, async () => {
    const [before, after] = await acrossIdleGap(() => viaFetch(otherOrigin));
    expect(after).not.toBe(before);
  });
});

describe('an agent the caller sets', () => {
  it('is used instead of the Milo agent', async () => {
    const noKeepAlive = new HttpAgent({ keepAlive: false });
    const first = await viaAxios(miloOrigin, { httpAgent: noKeepAlive });
    const second = await viaAxios(miloOrigin, { httpAgent: noKeepAlive });
    expect(second).not.toBe(first);
  });
});
