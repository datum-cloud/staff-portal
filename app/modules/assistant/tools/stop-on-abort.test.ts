import { stopOnAbort } from './stop-on-abort';
import { isStepCount, streamText, tool } from 'ai';
import { MockLanguageModelV4, simulateReadableStream } from 'ai/test';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 1, text: 1, reasoning: 0 },
};

/** Runs a reply that makes one tool call, calling `onStart` just before the tool runs. */
async function runToolCall(signal: AbortSignal, onStart: () => void) {
  const execute = vi.fn(async (_input: { email: string }) => 'done');
  const result = streamText({
    model: new MockLanguageModelV4({
      doStream: async () => ({
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start', warnings: [] },
            {
              type: 'tool-call',
              toolCallId: 'call-1',
              toolName: 'createContact',
              input: '{"email":"sam@example.test"}',
            },
            {
              type: 'finish',
              finishReason: { unified: 'tool-calls', raw: undefined },
              usage,
            },
          ],
        }),
      }),
    }),
    prompt: 'go',
    abortSignal: signal,
    stopWhen: isStepCount(1),
    tools: stopOnAbort({
      createContact: tool({ inputSchema: z.object({ email: z.string() }), execute }),
    }),
    onToolExecutionStart: onStart,
    onError: () => {},
  });
  await result.consumeStream();
  return execute;
}

describe('stopOnAbort', () => {
  it('does not run a tool call the SDK was about to start when the operator pressed Stop', async () => {
    const stop = new AbortController();

    const execute = await runToolCall(stop.signal, () => stop.abort());
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(execute).not.toHaveBeenCalled();
  });

  it('runs tool calls as before otherwise', async () => {
    const execute = await runToolCall(new AbortController().signal, () => {});

    expect(execute).toHaveBeenCalledOnce();
    expect(execute.mock.calls[0][0]).toEqual({ email: 'sam@example.test' });
  });
});
