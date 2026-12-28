import { assistantRoutes } from './assistant';
import { logger } from '@/utils/logger';
import { serve, type ServerType } from '@hono/node-server';
import { Hono } from 'hono';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GATEWAY = 'http://gateway.test';
const API = 'http://milo.test';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';

const { env } = vi.hoisted(() => ({ env: {} as Record<string, unknown> }));

const BASE_ENV = {
  API_URL: API,
  VERSION: 'test',
  chatbotEnabled: true,
  sentryExcludedProjects: [],
};
const GATEWAY_ENV = { ...BASE_ENV, aiGatewayUrl: GATEWAY, aiGatewayToken: 'gateway-token' };
/** Without a gateway, as in production. */
const DIRECT_ENV = { ...BASE_ENV, anthropicApiKey: 'anthropic-key' };

const useEnv = (values: Record<string, unknown>) => {
  for (const key of Object.keys(env)) delete env[key];
  Object.assign(env, values);
};

vi.mock('@/utils/config/env.server', () => ({ env }));
vi.mock('@/server/middleware', () => ({
  authMiddleware: () => async (_c: unknown, next: () => Promise<void>) => next(),
  getToken: () => 'token',
  getUserId: () => 'operator',
}));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { createRequestLogger: () => log, logger: log };
});

const realFetch = globalThis.fetch;

/** The gateway's answer to each model call in turn, and the platform API's answers. */
const modelCall = vi.fn<(init: RequestInit) => Response | Promise<Response>>();
const apiCall = vi.fn<(url: string, init: RequestInit) => Response | Promise<Response>>();

const json = (body: unknown) => Response.json(body);

const chunk = (model: string, delta: object, finish: string | null = null) =>
  `data: ${JSON.stringify({
    id: 'chat-1',
    object: 'chat.completion.chunk',
    created: 1,
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;

const sse = (write: (send: (text: string) => void) => Promise<void> | void) => {
  const encoder = new TextEncoder();
  return new Response(
    new ReadableStream({
      async start(controller) {
        await write((text) => controller.enqueue(encoder.encode(text)));
        controller.close();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } }
  );
};

const answer = (model: string, text: string) =>
  sse((send) => {
    send(chunk(model, { role: 'assistant', content: text }));
    send(chunk(model, {}, 'stop'));
    send('data: [DONE]\n\n');
  });

const toolCall = (name: string, input: object) => ({
  role: 'assistant',
  tool_calls: [
    {
      index: 0,
      id: 'call-1',
      type: 'function',
      function: { name, arguments: JSON.stringify(input) },
    },
  ],
});

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

/** Long enough for a model call or tool run that Stop failed to prevent to show up. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 150));

let server: ServerType;
let url: string;

const ask = (signal?: AbortSignal) =>
  realFetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: [{ id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] }],
    }),
    signal,
  });

beforeEach(async () => {
  useEnv(GATEWAY_ENV);
  vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
    const target = String(input instanceof Request ? input.url : input);
    if (target === `${GATEWAY}/v1/models`) return json({ data: [{ id: 'openai-claude-test' }] });
    if (target === `${GATEWAY}/anthropic/v1/models`) return json({ data: [] });
    if (target.startsWith(GATEWAY) || target === ANTHROPIC) return modelCall(init);
    if (target.startsWith(API)) return apiCall(target, init);
    throw new Error(`unexpected request: ${target}`);
  });

  // A real server: Stop reaches the route as a dropped connection.
  const app = new Hono().route('/api/assistant', assistantRoutes);
  await new Promise<void>((ready) => {
    server = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => ready());
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/assistant`;
});

afterEach(async () => {
  await new Promise((closed) => server.close(closed));
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('POST /api/assistant when the operator presses Stop', () => {
  it('makes no further model call once the running lookup finishes', async () => {
    const lookupStarted = deferred();
    const finishLookup = deferred();
    modelCall.mockImplementation(() =>
      sse((send) => {
        send(chunk('claude-test', toolCall('listOrgProjects', { orgName: 'acme' })));
        send(chunk('claude-test', {}, 'tool_calls'));
        send('data: [DONE]\n\n');
      })
    );
    apiCall.mockImplementation(async () => {
      lookupStarted.resolve();
      await finishLookup.promise;
      return json({ items: [] });
    });

    const stop = new AbortController();
    await ask(stop.signal);
    await lookupStarted.promise;
    stop.abort();
    await settle();
    finishLookup.resolve();
    await settle();

    expect(modelCall).toHaveBeenCalledOnce();
    expect(apiCall).toHaveBeenCalledOnce();
  });

  it('cancels the model call and does not start a contact change it asks for afterwards', async () => {
    const answering = deferred();
    const stopped = deferred();
    let modelSignal: AbortSignal | null | undefined;
    // A gateway that keeps sending after it was told to stop.
    modelCall.mockImplementation((init) => {
      modelSignal = init.signal;
      return sse(async (send) => {
        send(chunk('claude-test', { role: 'assistant', content: 'On it. ' }));
        answering.resolve();
        await stopped.promise;
        send(chunk('claude-test', toolCall('createContact', { email: 'sam@example.test' })));
        send(chunk('claude-test', {}, 'tool_calls'));
        send('data: [DONE]\n\n');
      });
    });
    apiCall.mockImplementation(() => json({ metadata: { name: 'contact-1' } }));

    const stop = new AbortController();
    await ask(stop.signal);
    await answering.promise;
    stop.abort();
    await settle();
    stopped.resolve();
    await settle();

    expect(apiCall).not.toHaveBeenCalled();
    expect(modelSignal?.aborted).toBe(true);
  });

  it('cancels the model call when Anthropic is called directly', async () => {
    useEnv(DIRECT_ENV);
    const answering = deferred();
    let modelSignal: AbortSignal | null | undefined;
    modelCall.mockImplementation((init) => {
      modelSignal = init.signal;
      return sse(async (send) => {
        const message = { id: 'msg-1', model: 'claude-test', usage: { input_tokens: 1 } };
        send(`data: ${JSON.stringify({ type: 'message_start', message })}\n\n`);
        answering.resolve();
        await settle();
      });
    });

    const stop = new AbortController();
    await ask(stop.signal);
    await answering.promise;
    stop.abort();

    await vi.waitFor(() => expect(modelSignal?.aborted).toBe(true));
    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith(
        'assistant request stopped',
        expect.objectContaining({ protocol: 'anthropic-direct' })
      )
    );
  });

  it('logs the request as stopped, not as a failure', async () => {
    const answering = deferred();
    modelCall.mockImplementation(() =>
      sse(async (send) => {
        send(chunk('claude-test', { role: 'assistant', content: 'Hello' }));
        answering.resolve();
        await settle();
      })
    );

    const stop = new AbortController();
    await ask(stop.signal);
    await answering.promise;
    stop.abort();

    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith(
        'assistant request stopped',
        expect.objectContaining({ userId: 'operator', model: 'openai-claude-test' })
      )
    );
    expect(logger.error).not.toHaveBeenCalled();
  });
});

describe('POST /api/assistant logging', () => {
  it('logs the model that answered next to the one requested', async () => {
    modelCall.mockImplementation(() => answer('qwen-test', 'Hello'));

    const response = await ask();
    expect(await response.text()).toContain('Hello');

    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith(
        'assistant request completed',
        expect.objectContaining({ model: 'openai-claude-test', answeredBy: ['qwen-test'] })
      )
    );
  });

  it('logs a gateway failure as an error', async () => {
    modelCall.mockImplementation(() =>
      Response.json({ error: { message: 'bad model' } }, { status: 400 })
    );

    await (await ask()).text();

    await vi.waitFor(() =>
      expect(logger.error).toHaveBeenCalledWith(
        'assistant stream failed',
        expect.objectContaining({ userId: 'operator', model: 'openai-claude-test' })
      )
    );
  });
});
