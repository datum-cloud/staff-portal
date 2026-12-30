import { runGqlQuery } from './client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Server path of createGqlClient: GRAPHQL_URL and the global fetch.
const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

const summaries = { userSummaries: [{ name: 'u1', email: 'u1@example.com' }] };
const ok = () =>
  new Response(JSON.stringify({ data: summaries }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

/** A fetch that answers only when released, and rejects when its own signal aborts. */
const heldFetch = () => {
  let release!: () => void;
  fetchMock.mockImplementation(
    (_input, init) =>
      new Promise<Response>((resolve, reject) => {
        release = () => resolve(ok());
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      })
  );
  return { release: () => release() };
};

const request = (signal?: AbortSignal) =>
  runGqlQuery(
    'StaffUserSummaries',
    { userSummaries: [{ names: ['u1'] }, { name: true, email: true }] },
    undefined,
    signal
  );

/** The signal urql gave its fetch. */
const urqlSignal = () => fetchMock.mock.calls[0][1]?.signal;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('GRAPHQL_URL', 'http://gql.test');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('runGqlQuery', () => {
  it('returns the data without a signal', async () => {
    fetchMock.mockResolvedValue(ok());

    expect(await request()).toEqual(summaries);
  });

  it('returns the data when the signal is not aborted', async () => {
    fetchMock.mockResolvedValue(ok());

    expect(await request(new AbortController().signal)).toEqual(summaries);
  });

  it('aborts the request and rejects with the reason when the signal aborts', async () => {
    heldFetch();
    const controller = new AbortController();
    const pending = request(controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(urqlSignal()?.aborted).toBe(true);
  });

  it('never sends when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(request(controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores an abort after the result arrived', async () => {
    const held = heldFetch();
    const controller = new AbortController();
    const pending = request(controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    held.release();
    expect(await pending).toEqual(summaries);
    controller.abort();
  });
});
