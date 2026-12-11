import { toBrowserWatchResponse } from './watch';
import { SERVER_ERROR_MESSAGE } from '@/utils/errors';
import { describe, expect, it } from 'vitest';

const upstreamStatus = (status: number, message: string) =>
  new Response(JSON.stringify({ kind: 'Status', status: 'Failure', message, code: status }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('toBrowserWatchResponse', () => {
  it('replaces a 5xx watch body with the generic message, keeping the status', async () => {
    const response = toBrowserWatchResponse(
      upstreamStatus(500, 'etcdserver: request timed out'),
      'req-watch'
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      message: SERVER_ERROR_MESSAGE,
      error: 'HttpError',
      requestId: 'req-watch',
    });
  });

  it('passes a 4xx watch body through unchanged', async () => {
    const forbidden = upstreamStatus(403, 'activities is forbidden');

    const response = toBrowserWatchResponse(forbidden, 'req-watch');

    expect(response).toBe(forbidden);
    expect((await response.json()).message).toBe('activities is forbidden');
  });

  it('passes a live stream through unchanged', () => {
    const stream = new Response('{"type":"ADDED"}\n', { status: 200 });

    expect(toBrowserWatchResponse(stream, 'req-watch')).toBe(stream);
  });
});
