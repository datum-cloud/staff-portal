import { assistantRoutes } from './assistant';
import { logger } from '@/utils/logger';
import { Chat } from '@ai-sdk/react';
import { serve, type ServerType } from '@hono/node-server';
import {
  DefaultChatTransport,
  isToolUIPart,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from 'ai';
import { Hono } from 'hono';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const GATEWAY = 'http://gateway.test';
const API = 'http://milo.test';
const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const AUDIT_LOG = `${API}/apis/activity.miloapis.com/v1alpha1/auditlogqueries`;

const { env, session } = vi.hoisted(() => ({
  env: {} as Record<string, unknown>,
  session: { userId: 'operator' },
}));

const BASE_ENV = {
  API_URL: API,
  VERSION: 'test',
  SESSION_SECRET: 'test-session-secret-at-least-32-chars',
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
  getUserId: () => session.userId,
}));
vi.mock('@/utils/logger', () => {
  const log = { info: vi.fn(), debug: vi.fn(), error: vi.fn(), warn: vi.fn() };
  return { createRequestLogger: () => log, logger: log };
});

const realFetch = globalThis.fetch;

/** The gateway's answer to each model call in turn, and the platform API's answers. */
const modelCall = vi.fn<(init: RequestInit) => Response | Promise<Response>>();
const apiCall = vi.fn<(url: string, init: RequestInit) => Response | Promise<Response>>();
/** Milo's audit log, asked whether an approval was used before. */
const auditCall = vi.fn<(init: RequestInit) => Response | Promise<Response>>();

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

/** Models give every call its own ID, and the server remembers the ones it ran. */
let callCount = 0;
const toolCall = (name: string, input: object) => ({
  role: 'assistant',
  tool_calls: [
    {
      index: 0,
      id: `call-${++callCount}`,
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
  session.userId = 'operator';
  useEnv(GATEWAY_ENV);
  vi.stubGlobal('fetch', (input: string | URL | Request, init: RequestInit = {}) => {
    const target = String(input instanceof Request ? input.url : input);
    // As the real one does: a cancelled request is never sent.
    init.signal?.throwIfAborted();
    if (target === `${GATEWAY}/v1/models`) return json({ data: [{ id: 'openai-claude-test' }] });
    if (target === `${GATEWAY}/anthropic/v1/models`) return json({ data: [] });
    if (target.startsWith(GATEWAY) || target === ANTHROPIC) return modelCall(init);
    if (target === AUDIT_LOG) return auditCall(init);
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

  it('cancels the model call and does not start a lookup it asks for afterwards', async () => {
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
        send(chunk('claude-test', toolCall('listOrgProjects', { orgName: 'acme' })));
        send(chunk('claude-test', {}, 'tool_calls'));
        send('data: [DONE]\n\n');
      });
    });
    apiCall.mockImplementation(() => json({ items: [] }));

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

describe('POST /api/assistant contact changes', () => {
  const CONTACTS = `${API}/apis/notification.miloapis.com/v1alpha1/namespaces/default`;
  const sam = { email: 'sam@example.test', givenName: 'Sam', familyName: 'Sample' };

  /** A reply that asks for one tool call. */
  const ask1 = (name: string, input: object) =>
    sse((send) => {
      send(chunk('claude-test', toolCall(name, input)));
      send(chunk('claude-test', {}, 'tool_calls'));
      send('data: [DONE]\n\n');
    });

  /** The chat as the browser runs it: approvals are sent once each has an answer. */
  const openChat = (messages: UIMessage[] = []) =>
    new Chat({
      messages,
      transport: new DefaultChatTransport({ api: url, fetch: realFetch }),
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    });

  const toolParts = (chat: { messages: UIMessage[] }) =>
    chat.messages.flatMap((message) => message.parts.filter(isToolUIPart));

  const approvalId = (chat: { messages: UIMessage[] }) => {
    const id = toolParts(chat).find((part) => part.state === 'approval-requested')?.approval?.id;
    if (!id) throw new Error('nothing is waiting for approval');
    return id;
  };

  const writes = () => apiCall.mock.calls.filter(([, init]) => init.method === 'POST');

  /** What the model was sent on its nth call. */
  const sentToModel = (call: number) => String(modelCall.mock.calls[call][0].body);

  /** A chat where the assistant has asked to create a contact for Sam. */
  const askedToCreate = async () => {
    modelCall.mockImplementationOnce(() => ask1('createContact', sam));
    const chat = openChat();
    await chat.sendMessage({ text: 'add Sam as a contact' });
    return chat;
  };

  /** Sends the chat back with its pending call changed, as an edited client could. */
  const sendEdited = async (chat: { messages: UIMessage[] }, edit: (part: any) => any) => {
    const messages = chat.messages.map((message) => ({
      ...message,
      parts: message.parts.map((part) => (isToolUIPart(part) ? edit(part) : part)),
    }));
    const response = await realFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
    });
    return response.text();
  };

  const approved = (part: any) => ({
    ...part,
    state: 'approval-responded',
    approval: { ...part.approval, approved: true },
  });

  beforeEach(({ task }) => {
    // Requests are limited per operator, so each test gets its own.
    session.userId = task.id;
    apiCall.mockImplementation((_url, init) =>
      json(init.method === 'POST' ? { metadata: { name: 'contact-1' } } : { items: [] })
    );
    modelCall.mockImplementation(() => answer('claude-test', 'Done.'));
    auditCall.mockImplementation(() => json({ status: { results: [] } }));
  });

  it('waits for the operator before creating a contact', async () => {
    const chat = await askedToCreate();

    expect(toolParts(chat)).toEqual([
      expect.objectContaining({ state: 'approval-requested', input: sam }),
    ]);
    expect(modelCall).toHaveBeenCalledOnce();
    expect(apiCall).not.toHaveBeenCalled();
  });

  it('waits on the direct Anthropic path too', async () => {
    useEnv(DIRECT_ENV);
    modelCall.mockImplementationOnce(() =>
      sse((send) => {
        const event = (data: object) => send(`data: ${JSON.stringify(data)}\n\n`);
        event({
          type: 'message_start',
          message: { id: 'msg-1', model: 'claude-test', usage: { input_tokens: 1 } },
        });
        event({
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 'call-1', name: 'createContact', input: {} },
        });
        event({
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: JSON.stringify(sam) },
        });
        event({ type: 'content_block_stop', index: 0 });
        event({
          type: 'message_delta',
          delta: { stop_reason: 'tool_use' },
          usage: { output_tokens: 1 },
        });
        event({ type: 'message_stop' });
      })
    );
    const chat = openChat();
    await chat.sendMessage({ text: 'add Sam as a contact' });

    expect(toolParts(chat)).toEqual([expect.objectContaining({ state: 'approval-requested' })]);
    expect(apiCall).not.toHaveBeenCalled();
    expect(
      await sendEdited(chat, (part) => approved({ ...part, approval: { id: 'x' } }))
    ).toContain('"type":"error"');
    expect(writes()).toHaveLength(0);
  });

  it('creates the contact once when the operator approves', async () => {
    const chat = await askedToCreate();
    await chat.addToolApprovalResponse({ id: approvalId(chat), approved: true });

    await vi.waitFor(() => expect(modelCall).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(chat.status).toBe('ready'));
    expect(writes()).toHaveLength(1);
    const [target, init] = writes()[0];
    expect(target).toBe(`${CONTACTS}/contacts`);
    expect(JSON.parse(String(init.body)).spec).toEqual(sam);
    expect(toolParts(chat)).toEqual([
      expect.objectContaining({
        state: 'output-available',
        output: expect.objectContaining({ created: true, name: 'contact-1' }),
      }),
    ]);
  });

  it("changes nothing when the operator declines, and tells the model it wasn't approved", async () => {
    const chat = await askedToCreate();
    await chat.addToolApprovalResponse({
      id: approvalId(chat),
      approved: false,
      reason: 'wrong email',
    });

    await vi.waitFor(() => expect(modelCall).toHaveBeenCalledTimes(2));
    expect(sentToModel(1)).toContain('wrong email');
    expect(writes()).toHaveLength(0);
  });

  it('rejects an approval the server never asked for', async () => {
    const chat = await askedToCreate();
    const reply = await sendEdited(chat, (part) =>
      approved({ ...part, approval: { id: 'made-up' } })
    );

    expect(reply).toContain('"type":"error"');
    expect(writes()).toHaveLength(0);
  });

  it('rejects an approval whose contact was changed after the operator saw it', async () => {
    const chat = await askedToCreate();
    const reply = await sendEdited(chat, (part) =>
      approved({ ...part, input: { ...sam, email: 'other@example.test' } })
    );

    expect(reply).toContain('"type":"error"');
    expect(writes()).toHaveLength(0);
  });

  it("rejects another operator's approval", async () => {
    const chat = await askedToCreate();
    session.userId = 'someone-else';
    const reply = await sendEdited(chat, approved);

    expect(reply).toContain('"type":"error"');
    expect(writes()).toHaveLength(0);
  });

  it('drops the change when the operator sends another message instead', async () => {
    const chat = await askedToCreate();
    await chat.sendMessage({ text: 'never mind, who owns acme?' });

    expect(chat.status).toBe('ready');
    expect(modelCall).toHaveBeenCalledTimes(2);
    expect(sentToModel(1)).toContain('sent another message instead');
    expect(writes()).toHaveLength(0);
  });

  it("doesn't repeat an approved change that was stopped, and the chat goes on", async () => {
    const chat = await askedToCreate();
    const writing = deferred();
    const finishWrite = deferred();
    apiCall.mockImplementation(async () => {
      writing.resolve();
      await finishWrite.promise;
      return json({ metadata: { name: 'contact-1' } });
    });
    void chat.addToolApprovalResponse({ id: approvalId(chat), approved: true });
    await writing.promise;
    await chat.stop();
    await settle();
    finishWrite.resolve();
    await settle();

    await chat.sendMessage({ text: 'did that work?' });

    expect(chat.status).toBe('ready');
    expect(sentToModel(1)).toContain('Stopped before it finished');
    expect(writes()).toHaveLength(1);
  });

  it('runs an approval once, even when a reloaded chat or second tab sends it again', async () => {
    const created = new Set<string>();
    apiCall.mockImplementation((_url, init) => {
      const { name } = JSON.parse(String(init.body)).metadata;
      if (created.has(name)) return Response.json({ message: 'exists' }, { status: 409 });
      created.add(name);
      return json({ metadata: { name } });
    });
    const chat = await askedToCreate();

    await sendEdited(chat, approved);
    const again = await sendEdited(chat, approved);

    expect(created.size).toBe(1);
    expect([...created][0]).toMatch(/^contact-[0-9a-f]+$/);
    expect(again).toContain('already ran');
  });

  it('refuses a name that is taken, when another server ran the approval', async () => {
    apiCall.mockImplementation(() => Response.json({ message: 'exists' }, { status: 409 }));
    const again = await sendEdited(await askedToCreate(), approved);

    expect(again).toContain('already ran');
  });

  it("doesn't run an approval again after a delete, before the audit log shows the create", async () => {
    // Nothing is taken and the log is still empty, as in the seconds after the first run.
    const chat = await askedToCreate();
    await sendEdited(chat, approved);
    const again = await sendEdited(chat, approved);

    expect(writes()).toHaveLength(1);
    expect(again).toContain('already ran');
  });

  it('lets an approval run again when the API refused the create', async () => {
    apiCall.mockImplementationOnce(() => Response.json({ message: 'denied' }, { status: 403 }));
    const chat = await askedToCreate();
    const refused = await sendEdited(chat, approved);
    const again = await sendEdited(chat, approved);

    expect(refused).toContain('denied');
    expect(again).not.toContain('already ran');
    expect(writes()).toHaveLength(2);
  });

  it("doesn't run an approval again when the create may have gone through", async () => {
    apiCall.mockImplementationOnce(() => Response.json({ message: 'timeout' }, { status: 504 }));
    const chat = await askedToCreate();
    await sendEdited(chat, approved);
    const again = await sendEdited(chat, approved);

    expect(again).toContain('already ran');
    expect(writes()).toHaveLength(1);
  });

  it("doesn't run an old approval again after staff deleted what it created", async () => {
    auditCall.mockImplementation(() =>
      json({ status: { results: [{ verb: 'create', objectRef: { name: 'contact-1' } }] } })
    );
    const again = await sendEdited(await askedToCreate(), approved);

    expect(writes()).toHaveLength(0);
    expect(again).toContain('already ran');
    const { filter } = JSON.parse(String(auditCall.mock.calls[0][0].body)).spec;
    expect(filter).toMatch(/objectRef\.name == 'contact-[0-9a-f]+'/);
    expect(filter).toContain("objectRef.resource == 'contacts'");
    expect(filter).toContain("verb == 'create'");
    expect(filter).toContain('responseStatus.code < 300');
  });

  it("changes nothing when it can't tell whether the approval was used", async () => {
    auditCall.mockImplementation(() => Response.json({ message: 'forbidden' }, { status: 403 }));
    const chat = await askedToCreate();
    const reply = await sendEdited(chat, approved);

    expect(reply).toContain("Couldn't check whether this change already ran");
    expect(writes()).toHaveLength(0);
  });

  it('changes nothing when the operator presses Stop during that check', async () => {
    const checking = deferred();
    const finishCheck = deferred();
    auditCall.mockImplementation(async () => {
      checking.resolve();
      await finishCheck.promise;
      return json({ status: { results: [] } });
    });
    const chat = await askedToCreate();
    void chat.addToolApprovalResponse({ id: approvalId(chat), approved: true });
    await checking.promise;
    await chat.stop();
    await settle();
    finishCheck.resolve();
    await settle();

    expect(writes()).toHaveLength(0);
  });

  it('rejects an approval asked for in an earlier week', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-27T23:59:00Z'));
    try {
      const chat = await askedToCreate();
      now.mockReturnValue(Date.parse('2026-12-28T00:01:00Z'));
      const reply = await sendEdited(chat, approved);

      expect(reply).toContain('"type":"error"');
      expect(writes()).toHaveLength(0);
    } finally {
      now.mockRestore();
    }
  });

  it('gives the model the names staff see for contact groups', async () => {
    apiCall.mockImplementation(() =>
      json({
        items: [{ metadata: { name: 'group-x7k2' }, spec: { displayName: 'Harbor Digest' } }],
      })
    );
    modelCall.mockImplementationOnce(() => ask1('listContactGroups', {}));
    await openChat().sendMessage({ text: 'which lists are there?' });

    expect(sentToModel(1)).toContain('Harbor Digest');
  });

  it.each([
    ['a lookup', 'listOrgProjects', { orgName: 'acme' }],
    ['the check before a change', 'addContactToGroup', { contactName: 'c-1', groupName: 'news' }],
  ])('goes on after %s was stopped', async (_label, tool, input) => {
    const reading = deferred();
    const finishRead = deferred();
    modelCall.mockImplementationOnce(() => ask1(tool, input));
    apiCall.mockImplementation(async () => {
      reading.resolve();
      await finishRead.promise;
      return json({ items: [] });
    });
    const chat = openChat();
    void chat.sendMessage({ text: 'go' });
    await reading.promise;
    await vi.waitFor(() => expect(toolParts(chat)[0]?.state).toBe('input-available'));
    await chat.stop();
    finishRead.resolve();
    await settle();

    await chat.sendMessage({ text: 'try again' });

    expect(chat.status).toBe('ready');
    expect(sentToModel(modelCall.mock.calls.length - 1)).toContain(
      'Stopped before it ran to the end'
    );
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['answered, with no approval', { state: 'approval-responded', approval: undefined }],
    ['answered, with a null approval', { state: 'approval-responded', approval: null }],
    ['answered, with neither yes nor no', { state: 'approval-responded', approval: { id: 'x' } }],
    ['unanswered, with no approval', { state: 'approval-requested', approval: undefined }],
  ])('goes on after a broken approval: %s', async (_label, broken) => {
    const asked = await askedToCreate();
    const chat = openChat(
      asked.messages.map((message) => ({
        ...message,
        parts: message.parts.map((part) =>
          isToolUIPart(part) ? ({ ...part, ...broken } as typeof part) : part
        ),
      }))
    );

    await chat.sendMessage({ text: 'who owns acme?' });

    expect(chat.error).toBeUndefined();
    expect(modelCall).toHaveBeenCalledTimes(2);
    expect(writes()).toHaveLength(0);
  });

  it('names the namespace when it is not the usual one', async () => {
    modelCall.mockImplementationOnce(() => ask1('createContact', { ...sam, namespace: 'other' }));
    const chat = openChat();
    await chat.sendMessage({ text: 'add Sam as a contact' });

    expect(toolParts(chat)[0].approval?.requestReason).toBe(
      'Create a contact for Sam Sample (sam@example.test) in the other namespace.'
    );
  });

  it('shows whose contact joins which list, as the platform names them', async () => {
    apiCall.mockImplementation((target) => {
      if (target === `${CONTACTS}/contacts/contact-1`) return json({ spec: sam });
      if (target === `${CONTACTS}/contactgroups/news`)
        return json({ spec: { displayName: 'Newsletter' } });
      return Response.json({ message: 'not found' }, { status: 404 });
    });
    modelCall.mockImplementationOnce(() =>
      ask1('addContactToGroup', { contactName: 'contact-1', groupName: 'news' })
    );
    const chat = openChat();
    await chat.sendMessage({ text: 'add them to the newsletter' });

    expect(toolParts(chat)[0].approval).toMatchObject({
      requestReason: 'Add Sam Sample (sam@example.test) to Newsletter.',
    });
    expect(writes()).toHaveLength(0);
  });

  it("doesn't ask for approval when the contact or list can't be found", async () => {
    apiCall.mockImplementation(() => Response.json({ message: 'not found' }, { status: 404 }));
    modelCall.mockImplementationOnce(() =>
      ask1('addContactToGroup', { contactName: 'contact-9', groupName: 'news' })
    );
    const chat = openChat();
    await chat.sendMessage({ text: 'add them to the newsletter' });

    expect(toolParts(chat)[0].state).toBe('output-denied');
    expect(sentToModel(1)).toContain("Couldn't read contact contact-9");
    expect(writes()).toHaveLength(0);
  });

  it.each([
    ['contact', '/contacts/contact-1', "Couldn't read contact contact-1"],
    ['list', '/contactgroups/news', "Couldn't read contact group news"],
  ])("says so when the %s can't be reached", async (_label, unreachable, reason) => {
    apiCall.mockImplementation((target) => {
      if (target.endsWith(unreachable)) throw new TypeError('fetch failed: 10.0.0.1');
      return json({ spec: { ...sam, displayName: 'Newsletter' } });
    });
    modelCall.mockImplementationOnce(() =>
      ask1('addContactToGroup', { contactName: 'contact-1', groupName: 'news' })
    );
    const chat = openChat();
    await chat.sendMessage({ text: 'add them to the newsletter' });

    expect(chat.error).toBeUndefined();
    expect(toolParts(chat)[0].state).toBe('output-denied');
    expect(sentToModel(1)).toContain(reason);
    expect(sentToModel(1)).not.toContain('10.0.0.1');
    expect(writes()).toHaveLength(0);
  });
});
